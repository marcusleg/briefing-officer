import type { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import { searchDocuments } from "@/lib/search/searchIndex";

/**
 * The reader's articles. Article views are the named lists of them, each
 * defined once; status changes belong to `@/lib/triage`.
 *
 * Every function takes the id of the signed-in reader. This module must never
 * be imported by a `"use server"` module that re-exports these functions, or a
 * browser could pass any user id. Client components may import its types.
 */

/** What the article list and article card render for each article. */
export const listedArticleInclude = {
  feed: true,
  lead: true,
  scrape: true,
} satisfies Prisma.ArticleInclude;

export type ListedArticle = Prisma.ArticleGetPayload<{
  include: typeof listedArticleInclude;
}>;

export type ArticleView =
  "inbox" | "readLater" | "archived" | "filtered" | "history" | "all";

/** Narrows a view to one feed's or one category's articles. */
export type ArticleScope = { feedId: number } | { categoryId: number };

/** One query of a view. A view lists its segments one after another. */
interface Segment {
  where: Prisma.ArticleWhereInput;
  orderBy: Prisma.ArticleOrderByWithRelationInput;
  /** Caps a list that only ever grows; counts ignore it. */
  take?: number;
}

/** How many articles Filtered, History and search list. */
const LIST_LIMIT = 50;

const unread: Segment = {
  where: { status: "UNREAD" },
  orderBy: { publicationDate: "desc" },
};

/** Oldest first, so the longest-waiting articles come up first. */
const readLater: Segment = {
  where: { status: "READ_LATER" },
  orderBy: { publicationDate: "asc" },
};

/**
 * The inbox is the unread articles followed by the Read Later ones, so saving
 * an article for later does not hide it from the page the reader triages on.
 * Two segments rather than one query sorted by `status`: SQLite stores the
 * enum as text, so a status sort would only get the groups in order by
 * accident of spelling.
 *
 * Filtered and History are ordered by when the article got there, and capped
 * because they only ever grow. Filtered holds both the AI's and the reader's
 * filter decisions: to the reader they are one pile of articles that did not
 * make the cut.
 *
 * All is every article whatever its status, newest first. It is uncapped, so
 * callers narrow it to one feed.
 */
const views: Record<ArticleView, Segment[]> = {
  inbox: [unread, readLater],
  readLater: [readLater],
  archived: [
    { where: { archived: true }, orderBy: { publicationDate: "desc" } },
  ],
  filtered: [
    {
      where: { status: "FILTERED" },
      orderBy: { statusChangedAt: "desc" },
      take: LIST_LIMIT,
    },
  ],
  history: [
    {
      where: { status: "DISMISSED" },
      orderBy: { statusChangedAt: "desc" },
      take: LIST_LIMIT,
    },
  ],
  all: [{ where: {}, orderBy: { publicationDate: "desc" } }],
};

const scopeWhere = (scope?: ArticleScope): Prisma.ArticleWhereInput =>
  !scope
    ? {}
    : "feedId" in scope
      ? { feedId: scope.feedId }
      : { feed: { feedCategoryId: scope.categoryId } };

/**
 * The reader's articles in a view, in the order the view shows them,
 * optionally narrowed to one feed or category.
 */
export const listArticles = async (
  userId: string,
  view: ArticleView,
  scope?: ArticleScope,
): Promise<ListedArticle[]> => {
  const segments = await Promise.all(
    views[view].map(({ where, orderBy, take }) =>
      prisma.article.findMany({
        include: listedArticleInclude,
        where: { ...where, ...scopeWhere(scope), userId },
        orderBy,
        take,
      }),
    ),
  );

  return segments.flat();
};

/**
 * How many of the reader's articles are in a view, optionally narrowed to one
 * feed or category, ignoring any list cap.
 */
export const countArticles = async (
  userId: string,
  view: ArticleView,
  scope?: ArticleScope,
): Promise<number> => {
  const counts = await Promise.all(
    views[view].map(({ where }) =>
      prisma.article.count({
        where: { ...where, ...scopeWhere(scope), userId },
      }),
    ),
  );

  return counts.reduce((sum, count) => sum + count, 0);
};

/**
 * How many of the reader's articles each feed has in a view, ignoring any list
 * cap. A feed with none is missing from the map.
 */
export const countArticlesByFeed = async (
  userId: string,
  view: ArticleView,
): Promise<Map<number, number>> => {
  const groups = await Promise.all(
    views[view].map(({ where }) =>
      prisma.article.groupBy({
        by: ["feedId"],
        where: { ...where, userId },
        _count: true,
      }),
    ),
  );

  const counts = new Map<number, number>();
  for (const { feedId, _count } of groups.flat()) {
    counts.set(feedId, (counts.get(feedId) ?? 0) + _count);
  }
  return counts;
};

/**
 * The reader's articles of any status that match a search query in their
 * title, lead or text, best match first, as ranked by the search index. Each
 * word of the query is a search term; an article matching more of them ranks
 * higher.
 */
export const searchArticles = async (
  userId: string,
  query: string,
): Promise<ListedArticle[]> => {
  const hits = searchDocuments(userId, query.split(/\s+/), {
    sort: "relevance",
    limit: LIST_LIMIT,
  });
  if (hits.length === 0) {
    return [];
  }

  // The index already filters by reader; filtering again means a stale index
  // row can never show another reader's article, and rows of deleted articles
  // drop out.
  const articles = await prisma.article.findMany({
    include: listedArticleInclude,
    where: { id: { in: hits.map((hit) => hit.articleId) }, userId },
  });
  const byId = new Map(articles.map((article) => [article.id, article]));

  return hits.flatMap((hit) => byId.get(hit.articleId) ?? []);
};

/**
 * Marks or unmarks one of the reader's articles as archived, leaving its
 * status and `statusChangedAt` be. Another reader's article fails like a
 * missing one.
 */
export const setArticleArchived = async (
  userId: string,
  articleId: number,
  archived: boolean,
) =>
  prisma.article.update({
    where: { id: articleId, userId },
    data: { archived },
  });
