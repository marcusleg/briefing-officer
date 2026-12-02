import type { ArticleStatus, Prisma } from "@/generated/prisma/client";
import { articlePath } from "@/lib/ai/chat/articlePath";
import type {
  ArticleReference,
  ChatStatusTarget,
} from "@/lib/ai/chat/toolRegistry";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";
import { searchDocuments, type SearchSort } from "@/lib/search/searchIndex";
import { changeArticleStatus } from "@/lib/triage";

/**
 * What the chat tools do, separate from their AI SDK definitions so it can be
 * tested directly. Every function takes the user id from the caller, never
 * from the model.
 */

/** Guards against outliers such as long PDFs; real articles are far shorter. */
export const ARTICLE_TEXT_LIMIT = 60_000;

// Status and archived filters run after the index lookup, so ask for plenty.
const CANDIDATES = 200;

export interface ChatArticle extends ArticleReference {
  feed: string;
  /** `YYYY-MM-DD` */
  published: string;
  status: ArticleStatus;
  archived: boolean;
  lead: string | null;
}

export interface SearchArticlesInput {
  terms?: string[];
  feeds?: number[];
  categories?: number[];
  from?: string;
  to?: string;
  sort: SearchSort;
  status?: ArticleStatus;
  archived?: boolean;
  limit: number;
}

export type SearchArticlesOutput =
  | {
      /** A search for words has a snippet of the text that matched. */
      results: (ChatArticle & { snippet?: string })[];
      /** Whether more articles matched than `results` holds. */
      more: boolean;
      /** The categories and feeds the search was limited to, by name. */
      scope?: string[];
    }
  | { error: string };

export type GetArticleOutput =
  | (ChatArticle & { link: string; text: string; truncated: boolean })
  | { error: string };

const chatArticleInclude = {
  feed: { select: { title: true } },
  lead: true,
} as const;

type ChatArticleRow = Prisma.ArticleGetPayload<{
  include: typeof chatArticleInclude;
}>;

const toChatArticle = (article: ChatArticleRow): ChatArticle => ({
  id: article.id,
  title: article.title,
  feed: article.feed.title,
  published: article.publicationDate.toISOString().slice(0, 10),
  status: article.status,
  archived: article.archived,
  lead: article.lead?.text ?? null,
  path: articlePath(article),
});

/**
 * The feeds a search is limited to: the given feeds and every feed in the
 * given categories, as far as they are the user's. Undefined when the search
 * names none; null when it names only ids the user has no feed or category
 * for.
 */
const resolveScope = async (
  userId: string,
  feedIds: number[] = [],
  categoryIds: number[] = [],
) => {
  if (feedIds.length === 0 && categoryIds.length === 0) {
    return undefined;
  }

  const [feeds, categories] = await Promise.all([
    prisma.feed.findMany({
      where: { userId, id: { in: feedIds } },
      select: { id: true, title: true },
      orderBy: { title: "asc" },
    }),
    prisma.feedCategory.findMany({
      where: { userId, id: { in: categoryIds } },
      select: { name: true, feeds: { select: { id: true } } },
      orderBy: { name: "asc" },
    }),
  ]);
  if (feeds.length === 0 && categories.length === 0) {
    return null;
  }

  return {
    feedIds: [
      ...new Set([
        ...feeds.map((feed) => feed.id),
        ...categories.flatMap((category) =>
          category.feeds.map((feed) => feed.id),
        ),
      ]),
    ],
    names: [
      ...categories.map((category) => category.name),
      ...feeds.map((feed) => feed.title),
    ],
  };
};

const startOfDay = (date: string) => new Date(`${date}T00:00:00.000Z`);
const endOfDay = (date: string) => new Date(`${date}T23:59:59.999Z`);

/** The newest (or oldest) articles of the given feeds, without search words. */
const latestArticles = async (
  userId: string,
  feedIds: number[],
  input: SearchArticlesInput,
) => {
  const direction = input.sort === "oldest" ? "asc" : "desc";
  const articles = await prisma.article.findMany({
    where: {
      userId,
      feedId: { in: feedIds },
      status: input.status,
      archived: input.archived,
      publicationDate: {
        gte: input.from ? startOfDay(input.from) : undefined,
        lte: input.to ? endOfDay(input.to) : undefined,
      },
    },
    include: chatArticleInclude,
    orderBy: [{ publicationDate: direction }, { id: direction }],
    take: input.limit + 1,
  });
  return articles.map(toChatArticle);
};

/** The articles matching the search words, best first. */
const matchingArticles = async (
  userId: string,
  terms: string[],
  feedIds: number[] | undefined,
  input: SearchArticlesInput,
) => {
  const hits = searchDocuments(userId, terms, {
    from: input.from,
    to: input.to,
    feedIds,
    sort: input.sort,
    limit: CANDIDATES,
  });
  if (hits.length === 0) {
    return [];
  }

  // The index already filters by user; checking again here means a stale or
  // wrong index row can never leak an article, and rows for deleted articles
  // simply vanish.
  const articles = await prisma.article.findMany({
    where: {
      id: { in: hits.map((hit) => hit.articleId) },
      userId,
      status: input.status,
      archived: input.archived,
    },
    include: chatArticleInclude,
  });
  const byId = new Map(articles.map((article) => [article.id, article]));

  return hits.flatMap((hit) => {
    const article = byId.get(hit.articleId);
    return article ? [{ ...toChatArticle(article), snippet: hit.snippet }] : [];
  });
};

export const searchArticlesForUser = async (
  userId: string,
  input: SearchArticlesInput,
): Promise<SearchArticlesOutput> => {
  const terms = (input.terms ?? []).filter((term) => term.trim());
  const scope = await resolveScope(userId, input.feeds, input.categories);
  if (scope === null) {
    return { error: "No feed or category with that id." };
  }
  const search =
    terms.length > 0
      ? () => matchingArticles(userId, terms, scope?.feedIds, input)
      : scope
        ? () => latestArticles(userId, scope.feedIds, input)
        : undefined;
  if (!search) {
    return { error: "Give search terms, a feed or a category." };
  }

  let found;
  try {
    found = await search();
  } catch (error) {
    logger.error({ err: error, userId }, "Article search failed.");
    return { error: "Search is unavailable right now." };
  }

  return {
    results: found.slice(0, input.limit),
    more: found.length > input.limit,
    ...(scope && { scope: scope.names }),
  };
};

export const getArticleForUser = async (
  userId: string,
  id: number,
): Promise<GetArticleOutput> => {
  const article = await prisma.article.findFirst({
    where: { id, userId },
    include: { ...chatArticleInclude, scrape: true },
  });
  if (!article) {
    // Same answer for "someone else's" and "doesn't exist".
    return { error: "not found" };
  }

  const articleText = article.scrape?.textContent ?? article.description ?? "";
  const truncated = articleText.length > ARTICLE_TEXT_LIMIT;

  return {
    ...toChatArticle(article),
    link: article.link,
    text: truncated ? articleText.slice(0, ARTICLE_TEXT_LIMIT) : articleText,
    truncated,
  };
};

/** The reader's feeds in one category, or those in none. */
export interface FeedGroup {
  category?: { id: number; name: string };
  feeds: { id: number; title: string }[];
}

/**
 * The reader's feeds, grouped by category, for the chat's instructions:
 * categories by name, then the feeds in none, each group's feeds by title.
 */
export const getFeedGroupsForUser = async (
  userId: string,
): Promise<FeedGroup[]> => {
  const feeds = await prisma.feed.findMany({
    where: { userId },
    select: {
      id: true,
      title: true,
      FeedCategory: { select: { id: true, name: true } },
    },
    orderBy: { title: "asc" },
  });

  const groups = new Map<number | undefined, FeedGroup>();
  for (const { FeedCategory: category, ...feed } of feeds) {
    const key = category?.id;
    const group = groups.get(key) ?? {
      ...(category && { category }),
      feeds: [],
    };
    group.feeds.push(feed);
    groups.set(key, group);
  }

  return [...groups.values()].sort((a, b) =>
    !a.category
      ? 1
      : !b.category
        ? -1
        : a.category.name.localeCompare(b.category.name),
  );
};

/** The article a chat was opened on, as its instructions carry it. */
export interface OpenedArticle extends ArticleReference {
  feed: string;
  language: string | null;
  text: string;
  /** Whether `text` stops short of the whole article text. */
  truncated: boolean;
}

/**
 * The article a chat is opened on, or null when the reader has no such
 * article or it has no article text: a text summary is written from the
 * article text alone, never from the feed's description.
 */
export const getOpenedArticleForUser = async (
  userId: string,
  id: number,
): Promise<OpenedArticle | null> => {
  const article = await prisma.article.findFirst({
    where: { id, userId },
    include: { feed: { select: { title: true } }, scrape: true },
  });
  const articleText = article?.scrape?.textContent;
  if (!article || !articleText) {
    return null;
  }

  return {
    id: article.id,
    title: article.title,
    feed: article.feed.title,
    path: articlePath(article),
    language: article.language,
    text: articleText.slice(0, ARTICLE_TEXT_LIMIT),
    truncated: articleText.length > ARTICLE_TEXT_LIMIT,
  };
};

export interface SetArticleStatusInput {
  ids: number[];
  status: ChatStatusTarget;
}

export type SetArticleStatusOutput =
  | {
      status: ChatStatusTarget;
      /**
       * Each changed article with the status it had before, which is what
       * undoing the change puts it back to.
       */
      changed: { id: number; previousStatus: ArticleStatus }[];
      alreadyInStatus: number;
      notFound: number;
    }
  | { error: string };

/**
 * Runs as soon as the model asks for it. The chat shows the outcome as a
 * record of the change, and the reader can ask to undo it.
 */
export const changeArticleStatusForUser = async (
  userId: string,
  { ids, status }: SetArticleStatusInput,
): Promise<SetArticleStatusOutput> => {
  let outcome;
  try {
    // Nothing is revalidated: the /feed pages render per request, and the
    // chat page refreshes its own navigation.
    outcome = await changeArticleStatus(userId, ids, { status });
  } catch (error) {
    logger.error({ err: error, userId }, "Chat status change failed.");
    return { error: "update failed" };
  }

  return {
    status,
    changed: outcome.changed,
    alreadyInStatus: outcome.alreadyInStatus.length,
    notFound: outcome.notFound.length,
  };
};
