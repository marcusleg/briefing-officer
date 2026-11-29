/**
 * The reader's statistics, for the feed dashboard and the navigation badges.
 *
 * Every function takes the reader's id. Deliberately not `"use server"`: an
 * exported function there becomes a server action a client could call with any
 * `userId`. Only server code may import this module; the dashboard reaches it
 * through `loadFeedDashboard`, which resolves the signed-in reader first.
 */
import { ArticleStatus } from "@/generated/prisma/client";
import { countArticles } from "@/lib/articleViews";
import prisma from "@/lib/prismaClient";
import {
  ArticlesPerFeedData,
  shapeArticlesPerFeedPerDay,
  shapeTokenUsage,
} from "@/lib/repository/statsTransforms";

export const getNumberOfReadLaterArticles = async (userId: string) =>
  countArticles(userId, "readLater");

export const getNumberOfUnreadArticles = async (userId: string) => {
  return prisma.article.count({
    where: {
      status: "UNREAD",
      userId,
    },
  });
};

export const getUnreadArticlesPerFeed = async (userId: string) => {
  const feedWithUnreadArticleCount = await prisma.feed.findMany({
    include: {
      _count: {
        select: {
          articles: { where: { status: "UNREAD" } },
        },
      },
    },
    where: { userId },
    orderBy: { id: "asc" },
  });

  return feedWithUnreadArticleCount.map((feed) => {
    return {
      feedId: feed.id,
      feedTitle: feed.title,
      unread: feed._count.articles,
    };
  });
};

/**
 * When the oldest article still waiting to be read was published, or `null`
 * when nothing is unread.
 */
export const getOldestUnreadPublicationDate = async (userId: string) => {
  const oldest = await prisma.article.findFirst({
    select: { publicationDate: true },
    where: { status: "UNREAD", userId },
    orderBy: { publicationDate: "asc" },
  });

  return oldest?.publicationDate ?? null;
};

/**
 * Every feed of the reader, in the order the dashboard hands its charts.
 *
 * The charts sit side by side, so a feed has to keep the same color in each of
 * them. Colors follow this list's order, and `id` only ever grows, so adding a
 * feed appends rather than re-coloring the ones already there.
 */
export const getChartFeeds = async (userId: string) => {
  return prisma.feed.findMany({
    select: { id: true, title: true },
    where: { userId },
    orderBy: { id: "asc" },
  });
};

const getDaysInDateRange = (from: Date, to: Date) => {
  if (from > to) {
    throw new Error("'from' date must be before or equal to 'to' date");
  }

  const dates: string[] = [];
  const current = new Date(from);

  while (current <= to) {
    dates.push(current.toISOString().split("T")[0]);
    current.setDate(current.getDate() + 1);
  }

  return dates;
};

/**
 * The UTC span covering every day in `dates`, as a Prisma date filter. Callers
 * must rule out an empty `dates` first — there is no span to build then.
 */
const utcRangeOf = (dates: string[]) => ({
  gte: `${dates[0]}T00:00:00.000Z`,
  lte: `${dates[dates.length - 1]}T23:59:59.999Z`,
});

/**
 * What the daily-per-feed charts render for a range that covers no days, which
 * `getDaysInDateRange` returns for an unparseable `from` or `to`.
 */
const noArticlesPerFeed = (): ArticlesPerFeedData => ({
  rows: [],
  feedKeys: [],
  dailyAverage: 0,
});

/** The ids of the reader's feeds, to key the per-feed series by. */
const getFeedIds = async (userId: string) => {
  const feeds = await prisma.feed.findMany({
    where: { userId },
    select: { id: true },
  });

  return new Set(feeds.map((feed) => feed.id));
};

/**
 * New articles per day and per feed, filed under the day they were published.
 */
export const getWeeklyArticleCountPerFeed = async (
  userId: string,
  from: Date,
  to: Date,
) => {
  const dates = getDaysInDateRange(from, to);

  if (dates.length === 0) return noArticlesPerFeed();

  const [feedIds, articles] = await Promise.all([
    getFeedIds(userId),
    prisma.article.findMany({
      select: { feedId: true, publicationDate: true },
      where: { publicationDate: utcRangeOf(dates), userId },
    }),
  ]);

  return shapeArticlesPerFeedPerDay(
    dates,
    articles.map(({ feedId, publicationDate }) => ({
      feedId,
      at: publicationDate,
    })),
    feedIds,
  );
};

/**
 * Articles that reached a terminal status per day and per feed, filed under the
 * day they got there, so the chart can stack the day's total by feed.
 */
const getStatusChangesPerFeedPerDay = async (
  userId: string,
  status: ArticleStatus,
  from: Date,
  to: Date,
) => {
  const dates = getDaysInDateRange(from, to);

  if (dates.length === 0) return noArticlesPerFeed();

  const [feedIds, articles] = await Promise.all([
    getFeedIds(userId),
    prisma.article.findMany({
      select: { feedId: true, statusChangedAt: true },
      where: { status, statusChangedAt: utcRangeOf(dates), userId },
    }),
  ]);

  return shapeArticlesPerFeedPerDay(
    dates,
    articles.map(({ feedId, statusChangedAt }) => ({
      feedId,
      at: statusChangedAt,
    })),
    feedIds,
  );
};

/** Articles the reader dismissed. */
export const getDismissedArticlesPerDay = async (
  userId: string,
  from: Date,
  to: Date,
) => getStatusChangesPerFeedPerDay(userId, "DISMISSED", from, to);

/**
 * Articles that never made it to the reader — whether the model filtered them
 * against the feed's keywords or the reader rejected them by hand. This matches
 * what the Filtered view lists.
 */
export const getFilteredArticlesPerDay = async (
  userId: string,
  from: Date,
  to: Date,
) => getStatusChangesPerFeedPerDay(userId, "FILTERED", from, to);

export const getTokenUsageHistory = async (
  userId: string,
  from: Date,
  to: Date,
) => {
  const dates = getDaysInDateRange(from, to);

  const raw = await prisma.tokenUsage.findMany({
    where: {
      userId,
      date: {
        in: dates,
      },
    },
  });

  return shapeTokenUsage(raw, dates.length);
};

/** A range-bound snapshot of everything the feed dashboard shows. */
export type FeedDashboard = Awaited<ReturnType<typeof getFeedDashboard>>;

/**
 * Everything the feed dashboard shows for the range from `from` to `to`. The
 * feed list and the unread breakdown are snapshots of right now and do not
 * depend on the range.
 */
export const getFeedDashboard = async (
  userId: string,
  from: Date,
  to: Date,
) => {
  const [
    feeds,
    unreadPerFeed,
    oldestUnread,
    tokenUsage,
    newArticles,
    dismissedArticles,
    filteredArticles,
  ] = await Promise.all([
    getChartFeeds(userId),
    getUnreadArticlesPerFeed(userId),
    getOldestUnreadPublicationDate(userId),
    getTokenUsageHistory(userId, from, to),
    getWeeklyArticleCountPerFeed(userId, from, to),
    getDismissedArticlesPerDay(userId, from, to),
    getFilteredArticlesPerDay(userId, from, to),
  ]);

  return {
    feeds,
    unreadPerFeed,
    oldestUnread,
    tokenUsage,
    newArticles,
    dismissedArticles,
    filteredArticles,
  };
};
