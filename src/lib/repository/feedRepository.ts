import { FeedFilterKind, Prisma } from "@/generated/prisma/client";
import { isDatabaseId } from "@/lib/databaseId";
import { dedupeKeywords, sortKeywords } from "@/lib/feedFilters";
import { enqueue, enqueueMany } from "@/lib/jobs/jobRepository";
import { wakeWorker } from "@/lib/jobs/worker";
import logger from "@/lib/logger";
import {
  checkUrl,
  FETCH_REFUSED_MESSAGE,
  FetchRefusedError,
} from "@/lib/network/fetchGuard";
import prisma from "@/lib/prismaClient";
import { readFeed, type ReadFeed } from "@/lib/readFeed";
import { CategorySchema, FeedSchema } from "@/lib/repository/feedSchema";
import { compareText } from "@/lib/utils";
import { revalidatePath } from "next/cache";

/**
 * The reader's feeds, categories and keyword filters.
 *
 * Callers pass the id of the signed-in reader. This module must never be
 * imported by a `"use server"` module that exports these functions, or a
 * browser could pass any user id. Clients reach it through the server actions
 * in `@/app/feed/actions`, which resolve the signed-in reader first.
 */

/**
 * Deduplicated in JavaScript rather than with `createMany({ skipDuplicates })`,
 * which Prisma's SQLite connector does not support. The database's unique
 * constraint remains the backstop.
 */
const filterRows = (
  feedId: number,
  interests: string[],
  disinterests: string[],
) => [
  ...dedupeKeywords(interests).map((text) => ({
    feedId,
    kind: "INTEREST" as FeedFilterKind,
    text,
  })),
  ...dedupeKeywords(disinterests).map((text) => ({
    feedId,
    kind: "DISINTEREST" as FeedFilterKind,
    text,
  })),
];

/** One of the reader's feeds. Another reader's feed is null like a missing one. */
export const getFeed = async (
  userId: string,
  feedId: number,
  db: Prisma.TransactionClient = prisma,
) => db.feed.findUnique({ where: { id: feedId, userId } });

/**
 * One of the reader's categories. Another reader's category is null like a
 * missing one.
 */
export const getCategory = async (userId: string, categoryId: number) =>
  prisma.feedCategory.findUnique({ where: { id: categoryId, userId } });

/**
 * One of the reader's feeds, for callers that cannot go on without it. The
 * server actions forward feed ids straight from the client, so an id is only
 * acted on once it is known to belong to the reader. Another reader's feed
 * throws like a missing one.
 */
export const getFeedOrThrow = async (
  userId: string,
  feedId: number,
  db?: Prisma.TransactionClient,
) => {
  const feed = await getFeed(userId, feedId, db);
  if (!feed) {
    throw new Error("Feed not found");
  }
  return feed;
};

/**
 * Throws unless the category is the reader's, or there is none to check.
 * Category ids come straight from the client too.
 */
const ensureOwnCategory = async (
  categoryId: number | null | undefined,
  userId: string,
) => {
  // Filing a feed under no category needs no check.
  if (categoryId === undefined || categoryId === null) {
    return;
  }

  if (!(await getCategory(userId, categoryId))) {
    throw new Error("Category not found");
  }
};

/**
 * What saving a feed reports back to the form. A link the server refuses to
 * fetch is the Reader's to fix, so it comes back as a field error rather than
 * a thrown one, whose message Next.js hides in production.
 */
export type SaveFeedResult = { ok: true } | { ok: false; linkError: string };

const refusedLink: SaveFeedResult = {
  ok: false,
  linkError: FETCH_REFUSED_MESSAGE,
};

export const createFeed = async (
  userId: string,
  feed: FeedSchema,
): Promise<SaveFeedResult> => {
  await ensureOwnCategory(feed.feedCategoryId, userId);

  let readResult: ReadFeed | null;
  try {
    readResult = await readFeed(feed.link);
  } catch (error) {
    if (error instanceof FetchRefusedError) {
      logger.info({ err: error, link: feed.link }, "Refused to add feed.");
      return refusedLink;
    }
    throw error;
  }

  if (!readResult?.title) {
    throw new Error("Invalid feed");
  }

  const createdFeed = await prisma.feed.create({
    data: {
      title: feed.title || readResult.title,
      link: feed.link,
      autoRefresh: feed.autoRefresh,
      feedCategoryId: feed.feedCategoryId ?? null,
      lastFetched: new Date(0),
      userId: userId,
    },
  });

  // DEFAULT_DISINTERESTS is no longer merged in here: the form prefills them
  // into feed.disinterests so the reader can delete one before the feed
  // exists. Merging them here too would put a removed default right back.
  await prisma.feedFilter.createMany({
    data: filterRows(createdFeed.id, feed.interests, feed.disinterests),
  });

  revalidatePath("/feed", "layout");

  await enqueue("FETCH_FEED_ICON", createdFeed.id);
  await refreshFeed(userId, createdFeed.id);

  return { ok: true };
};

export const deleteFeed = async (userId: string, feedId: number) => {
  await prisma.article.deleteMany({ where: { feedId: feedId, userId } });
  await prisma.feed.delete({ where: { id: feedId, userId } });

  revalidatePath("/feed", "layout");
};

/**
 * Queues a fetch of one feed. The reader asked, so `autoRefresh` does not
 * matter here. The worker picks the job up within milliseconds; open pages
 * learn about new articles over the event stream.
 */
export const refreshFeed = async (userId: string, feedId: number) => {
  await getFeedOrThrow(userId, feedId);

  await enqueue("REFRESH_FEED", feedId);
  wakeWorker();
};

const queueRefreshes = async (where: Prisma.FeedWhereInput) => {
  const feeds = await prisma.feed.findMany({
    where: { ...where, autoRefresh: true },
    select: { id: true },
  });

  await enqueueMany(
    "REFRESH_FEED",
    feeds.map((feed) => feed.id),
  );
  wakeWorker();
};

export const refreshCategoryFeeds = async (
  userId: string,
  categoryId: number,
) => {
  await queueRefreshes({ userId, feedCategoryId: categoryId });
};

export const refreshFeeds = async (userId: string) => {
  await queueRefreshes({ userId });
};

export const updateFeed = async (
  userId: string,
  feedId: number,
  feed: FeedSchema,
): Promise<SaveFeedResult> => {
  await ensureOwnCategory(feed.feedCategoryId, userId);

  const refusal = await checkUrl(feed.link);
  if (refusal) {
    logger.info(
      { err: refusal, feedId, link: feed.link },
      "Refused to update feed.",
    );
    return refusedLink;
  }

  const linkChanged = await prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const { link } = await getFeedOrThrow(userId, feedId, tx);
      const linkChanged = link !== feed.link;

      await tx.feed.update({
        where: { id: feedId, userId },
        data: {
          title: feed.title,
          link: feed.link,
          autoRefresh: feed.autoRefresh,
          feedCategoryId: feed.feedCategoryId ?? null,
          // A new link may belong to another website, whose icon differs.
          ...(linkChanged && { iconCheckedAt: null }),
        },
      });
      if (linkChanged) {
        await tx.feedIcon.deleteMany({ where: { feedId } });
      }

      await tx.feedFilter.deleteMany({ where: { feedId } });
      await tx.feedFilter.createMany({
        data: filterRows(feedId, feed.interests, feed.disinterests),
      });

      return linkChanged;
    },
  );

  revalidatePath("/feed", "layout");

  if (linkChanged) {
    await enqueue("FETCH_FEED_ICON", feedId);
  }
  await refreshFeed(userId, feedId);

  return { ok: true };
};

/**
 * When the most recently fetched of the reader's feeds was fetched, or null
 * when the reader has no feeds.
 */
export const getLastFetched = async (userId: string): Promise<Date | null> => {
  const { _max } = await prisma.feed.aggregate({
    _max: { lastFetched: true },
    where: { userId },
  });
  return _max.lastFetched;
};

/** The reader's feed's icon, or null when there is none or no such feed. */
export const getFeedIcon = async (userId: string, feedId: number) => {
  if (!isDatabaseId(feedId)) {
    return null;
  }
  return prisma.feedIcon.findFirst({
    where: { feedId, feed: { userId } },
    select: { data: true, type: true },
  });
};

export const getCategories = async (userId: string) =>
  prisma.feedCategory.findMany({
    where: { userId },
    orderBy: { name: "asc" },
  });

/**
 * All of the reader's feeds, sorted by title within their categories. The
 * categories come in alphabetical order, those without feeds included, and
 * then the feeds without a category, if there are any.
 */
export const listFeedsByCategory = async (userId: string) => {
  const categories = await getCategories(userId);
  const feeds = await prisma.feed.findMany({
    where: { userId },
    // Only whether an icon exists, not its bytes.
    include: { icon: { select: { feedId: true } } },
  });

  // Sorted here because SQLite puts every capital before "a".
  categories.sort((a, b) => compareText(a.name, b.name));
  feeds.sort((a, b) => compareText(a.title, b.title));

  const feedsIn = (categoryId: number | null) =>
    feeds.filter((feed) => feed.feedCategoryId === categoryId);
  const uncategorized = feedsIn(null);

  return [
    ...categories.map((category) => ({
      category,
      feeds: feedsIn(category.id),
    })),
    ...(uncategorized.length > 0
      ? [{ category: null, feeds: uncategorized }]
      : []),
  ];
};

/** The reader's feeds in one category, or those in none. */
export type FeedGroup = Awaited<ReturnType<typeof listFeedsByCategory>>[number];

export const createCategory = async (
  userId: string,
  category: CategorySchema,
) => {
  await prisma.feedCategory.create({
    data: {
      ...category,
      userId: userId,
    },
  });

  revalidatePath("/feed", "layout");
};

export const updateCategory = async (
  userId: string,
  categoryId: number,
  category: CategorySchema,
) => {
  await prisma.feedCategory.update({
    where: { id: categoryId, userId },
    data: {
      ...category,
    },
  });

  revalidatePath("/feed", "layout");
};

export const deleteCategory = async (userId: string, categoryId: number) => {
  await ensureOwnCategory(categoryId, userId);

  await prisma.$transaction([
    // First, update all feeds in this category to have no category
    prisma.feed.updateMany({
      where: { feedCategoryId: categoryId },
      data: { feedCategoryId: null },
    }),
    // Then delete the category
    prisma.feedCategory.delete({
      where: { id: categoryId, userId },
    }),
  ]);

  revalidatePath("/feed", "layout");
};

export const getFeedFilters = async (userId: string, feedId: number) => {
  await getFeedOrThrow(userId, feedId);

  const filters = await prisma.feedFilter.findMany({
    where: { feedId },
    orderBy: { createdAt: "asc" },
  });

  const textsOfKind = (kind: FeedFilterKind) =>
    filters.filter((filter) => filter.kind === kind).map((f) => f.text);

  return {
    interests: sortKeywords(textsOfKind("INTEREST")),
    disinterests: sortKeywords(textsOfKind("DISINTEREST")),
  };
};

/**
 * Idempotent by way of `upsert` rather than
 * `createMany({ skipDuplicates: true })`, which Prisma's SQLite connector does
 * not support. Adding an entry that is already present is something the reader
 * meant, not an error to report.
 *
 * The upsert's `where` only catches an exact-text match; SQLite's unique
 * index is case-sensitive, and Prisma's SQLite connector does not support
 * `mode: "insensitive"`. So a case-insensitive match against this feed's
 * existing rows of the same kind is checked in JavaScript first — matching
 * how `dedupeKeywords` in feedFilters.ts already treats "Politics" and
 * "politics" as the same entry elsewhere in this feature.
 */
export const addFeedFilter = async (
  userId: string,
  feedId: number,
  kind: FeedFilterKind,
  text: string,
) => {
  await getFeedOrThrow(userId, feedId);

  const existing = await prisma.feedFilter.findMany({
    where: { feedId, kind },
    select: { text: true },
  });

  if (
    existing.some((filter) => filter.text.toLowerCase() === text.toLowerCase())
  ) {
    return;
  }

  await prisma.feedFilter.upsert({
    where: { feedId_kind_text: { feedId, kind, text } },
    create: { feedId, kind, text },
    update: {},
  });

  // Deliberately does not revalidate: the only caller keeps a popover open
  // over the article that triggered this filter, so the reader can add more
  // keywords or use Undo. Revalidating here would refresh the inbox list out
  // from under it — the article drops out of the UNREAD query, its
  // ArticleCard unmounts, and the popover vanishes mid-interaction. The
  // caller revalidates itself once the popover closes instead.
};

export const removeFeedFilter = async (
  userId: string,
  feedId: number,
  kind: FeedFilterKind,
  text: string,
) => {
  await getFeedOrThrow(userId, feedId);

  await prisma.feedFilter.deleteMany({ where: { feedId, kind, text } });

  // Deliberately does not revalidate — same reasoning as addFeedFilter above:
  // the only caller keeps a popover open over the affected article, and
  // revalidating would unmount it mid-interaction.
};
