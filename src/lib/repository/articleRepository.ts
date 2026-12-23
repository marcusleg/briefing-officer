import type { ArticleStatus, Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import { searchDocuments } from "@/lib/search/searchIndex";
import readingTime from "reading-time";

/**
 * The reader's articles. Article views are the named lists of them, each
 * defined once; status changes belong to `@/lib/triage`.
 *
 * Every function takes the id of the signed-in reader. This module must never
 * be imported by a `"use server"` module that re-exports these functions, or a
 * browser could pass any user id. Client components may import its types.
 */

/**
 * An article as its card, its text summary page and the buttons on both render
 * it. All of it is sent to the browser, so it says what they need to know about
 * the Article Text and never holds the text itself.
 */
export interface CardArticle {
  id: number;
  title: string;
  /** The URL of the source. */
  link: string;
  commentsLink: string | null;
  publicationDate: Date;
  status: ArticleStatus;
  starred: boolean;
  /** Why the article was last filtered; kept after it is restored. */
  filterReason: string | null;
  feed: { id: number; title: string };
  /** The author to display, or null when neither feed nor source names one. */
  author: string | null;
  /** The lead's text, or null until it is written. */
  lead: string | null;
  /** Whether there is any Article Text to write a lead or text summary from. */
  hasText: boolean;
  /** Such as "4 min read", or null when the article was never scraped. */
  readingTime: string | null;
}

/** What `toCardArticle` reads, and the sort values of the paged views. */
const cardArticleSelect = {
  id: true,
  title: true,
  link: true,
  commentsLink: true,
  publicationDate: true,
  status: true,
  statusChangedAt: true,
  starred: true,
  filterReason: true,
  author: true,
  feed: { select: { id: true, title: true } },
  lead: { select: { text: true } },
  scrape: { select: { textContent: true, author: true } },
} satisfies Prisma.ArticleSelect;

type CardArticleRow = Prisma.ArticleGetPayload<{
  select: typeof cardArticleSelect;
}>;

/**
 * The author declared in the feed wins: the publisher stated it deliberately,
 * whereas Readability infers its byline from the article page and regularly
 * picks up a section name, a "share" link, or nothing at all. The scraped
 * byline is only a fallback for feeds that carry no author.
 *
 * The scraper stores "" when Readability finds no byline, so empty strings are
 * treated the same as a missing value.
 */
const displayAuthor = ({ author, scrape }: CardArticleRow): string | null =>
  author?.trim() || scrape?.author.trim() || null;

/** Names every field, so that nothing else a row holds reaches the browser. */
const toCardArticle = (row: CardArticleRow): CardArticle => ({
  id: row.id,
  title: row.title,
  link: row.link,
  commentsLink: row.commentsLink,
  publicationDate: row.publicationDate,
  status: row.status,
  starred: row.starred,
  filterReason: row.filterReason,
  feed: { id: row.feed.id, title: row.feed.title },
  author: displayAuthor(row),
  lead: row.lead?.text ?? null,
  hasText: Boolean(row.scrape?.textContent),
  readingTime: row.scrape ? readingTime(row.scrape.textContent).text : null,
});

/** Narrows a view to one feed's or one category's articles. */
export type ArticleScope = { feedId: number } | { categoryId: number };

/** One query of a whole view. A whole view lists its segments in order. */
interface Segment {
  where: Prisma.ArticleWhereInput;
  orderBy: Prisma.ArticleOrderByWithRelationInput;
}

/**
 * A view that only ever grows, listed a page at a time, newest first by
 * `sortBy`.
 */
interface PagedView {
  where: Prisma.ArticleWhereInput;
  sortBy: "publicationDate" | "statusChangedAt";
}

/** How many articles one page of a paged view lists. */
const PAGE_SIZE = 50;

/** How many results a search lists. */
const SEARCH_LIMIT = 50;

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
 * Whole views are listed in full, because the reader works through them.
 */
const wholeViews = {
  inbox: [unread, readLater],
  unread: [unread],
  readLater: [readLater],
} satisfies Record<string, Segment[]>;

/**
 * Filtered and History are ordered by when the article got there. Filtered
 * holds both the AI's and the reader's filter decisions: to the reader they
 * are one pile of articles that did not make the cut.
 *
 * All is every article whatever its status.
 */
const pagedViews = {
  starred: { where: { starred: true }, sortBy: "publicationDate" },
  filtered: { where: { status: "FILTERED" }, sortBy: "statusChangedAt" },
  history: { where: { status: "DISMISSED" }, sortBy: "statusChangedAt" },
  all: { where: {}, sortBy: "publicationDate" },
} satisfies Record<string, PagedView>;

export type ArticleView = keyof typeof wholeViews | keyof typeof pagedViews;

const isPaged = (view: ArticleView): view is keyof typeof pagedViews =>
  view in pagedViews;

/** The conditions of a view's queries, one per segment. */
const wheresOf = (view: ArticleView): Prisma.ArticleWhereInput[] =>
  isPaged(view)
    ? [pagedViews[view].where]
    : wholeViews[view].map(({ where }) => where);

const scopeWhere = (scope?: ArticleScope): Prisma.ArticleWhereInput =>
  !scope
    ? {}
    : "feedId" in scope
      ? { feedId: scope.feedId }
      : { feed: { feedCategoryId: scope.categoryId } };

/**
 * Which page of a paged view to list, as it appears in the page's URL: the
 * articles older or newer than a cursor, or the first page when neither is
 * given. A cursor is a position in the view's order, so articles leaving or
 * joining the view while the reader pages through it are neither skipped nor
 * repeated.
 */
export interface PageRequest {
  older?: string;
  newer?: string;
}

/** A position in a paged view's order: a sort value and an article id. */
interface Cursor {
  value: Date;
  id: number;
}

const formatCursor = ({ value, id }: Cursor) => `${value.getTime()}_${id}`;

/** The cursor a page request names, or none when it is missing or malformed. */
const parseCursor = (cursor: unknown): Cursor | undefined => {
  const match =
    typeof cursor === "string" ? /^(-?\d+)_(\d+)$/.exec(cursor) : null;
  if (!match) {
    return undefined;
  }
  const value = new Date(Number(match[1]));
  const id = Number(match[2]);
  return Number.isNaN(value.getTime()) || !Number.isSafeInteger(id)
    ? undefined
    : { value, id };
};

/** A view's articles to show, with the links to the pages around them. */
export interface ArticlePage {
  articles: CardArticle[];
  /** How many articles the whole view holds, across all its pages. */
  total: number;
  /** The next page of older articles, when there is one. */
  older?: PageRequest;
  /** The previous page of newer articles, when there is one. */
  newer?: PageRequest;
}

interface ListOptions {
  scope?: ArticleScope;
  /** Ignored by whole views, which are always listed in full. */
  page?: PageRequest;
}

/**
 * The reader's articles in a view, in the order the view shows them,
 * optionally narrowed to one feed or category. Whole views are listed in full;
 * paged views list one page of `PAGE_SIZE` articles. A malformed cursor lists
 * the first page, and so does one with no articles beyond it.
 */
export const listArticles = async (
  userId: string,
  view: ArticleView,
  { scope, page = {} }: ListOptions = {},
): Promise<ArticlePage> => {
  if (!isPaged(view)) {
    const articles = await listWhole(userId, wholeViews[view], scope);
    return { articles, total: articles.length };
  }

  const [listed, total] = await Promise.all([
    listPage(
      { ...pagedViews[view].where, ...scopeWhere(scope), userId },
      pagedViews[view].sortBy,
      page,
    ),
    countArticles(userId, view, scope),
  ]);

  return { ...listed, total };
};

const listWhole = async (
  userId: string,
  segments: Segment[],
  scope?: ArticleScope,
) => {
  const lists = await Promise.all(
    segments.map(({ where, orderBy }) =>
      prisma.article.findMany({
        select: cardArticleSelect,
        where: { ...where, ...scopeWhere(scope), userId },
        orderBy,
      }),
    ),
  );

  return lists.flat().map(toCardArticle);
};

/** Toward older articles, or toward newer ones. */
type Direction = "older" | "newer";

const listPage = async (
  where: Prisma.ArticleWhereInput,
  sortBy: PagedView["sortBy"],
  page: PageRequest,
): Promise<Omit<ArticlePage, "total">> => {
  const cursorOf = (article: CardArticleRow): Cursor => ({
    value: article[sortBy],
    id: article.id,
  });

  /** The articles beyond a position, nearest first. */
  const beyond = (
    direction: Direction,
    cursor: Cursor | undefined,
    take: number,
  ) => {
    const compare = direction === "older" ? "lt" : "gt";
    const order = direction === "older" ? "desc" : "asc";
    return prisma.article.findMany({
      select: cardArticleSelect,
      where: cursor
        ? {
            ...where,
            OR: [
              { [sortBy]: { [compare]: cursor.value } },
              { [sortBy]: cursor.value, id: { [compare]: cursor.id } },
            ],
          }
        : where,
      orderBy: [{ [sortBy]: order }, { id: order }],
      take,
    });
  };

  const firstPage = async () => {
    const articles = await beyond("older", undefined, PAGE_SIZE + 1);
    return withLinks(articles.slice(0, PAGE_SIZE), articles.length > PAGE_SIZE);
  };

  /** The link to the page of articles newer than `first`, if any; queries. */
  const newerLink = async (
    first: CardArticleRow,
  ): Promise<PageRequest | undefined> => {
    const newerCount = (await beyond("newer", cursorOf(first), PAGE_SIZE + 1))
      .length;
    if (newerCount === 0) {
      return undefined;
    }
    // A newer page that would reach the top of the view is the first page,
    // so paging back always ends on the first page as it stands.
    if (newerCount <= PAGE_SIZE) {
      return {};
    }
    return { newer: formatCursor(cursorOf(first)) };
  };

  /** The articles of `rows` with the links to the pages around them; queries. */
  const withLinks = async (rows: CardArticleRow[], hasOlder: boolean) => {
    const articles = rows.map(toCardArticle);
    const first = rows.at(0);
    const last = rows.at(-1);
    if (!first || !last) {
      return { articles };
    }
    return {
      articles,
      older: hasOlder ? { older: formatCursor(cursorOf(last)) } : undefined,
      newer: await newerLink(first),
    };
  };

  const newerCursor = parseCursor(page.newer);
  if (newerCursor) {
    const articles = await beyond("newer", newerCursor, PAGE_SIZE + 1);
    if (articles.length <= PAGE_SIZE) {
      return firstPage();
    }
    return withLinks(articles.slice(0, PAGE_SIZE).reverse(), true);
  }

  const olderCursor = parseCursor(page.older);
  if (olderCursor) {
    const articles = await beyond("older", olderCursor, PAGE_SIZE + 1);
    if (articles.length === 0) {
      return firstPage();
    }
    return withLinks(articles.slice(0, PAGE_SIZE), articles.length > PAGE_SIZE);
  }

  return firstPage();
};

/**
 * How many of the reader's articles are in a view, across all its pages,
 * optionally narrowed to one feed or category.
 */
export const countArticles = async (
  userId: string,
  view: ArticleView,
  scope?: ArticleScope,
): Promise<number> => {
  const counts = await Promise.all(
    wheresOf(view).map((where) =>
      prisma.article.count({
        where: { ...where, ...scopeWhere(scope), userId },
      }),
    ),
  );

  return counts.reduce((sum, count) => sum + count, 0);
};

/**
 * How many of the reader's articles each feed has in a view, across all its
 * pages. A feed with none is missing from the map.
 */
export const countArticlesByFeed = async (
  userId: string,
  view: ArticleView,
): Promise<Map<number, number>> => {
  const groups = await Promise.all(
    wheresOf(view).map((where) =>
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
): Promise<CardArticle[]> => {
  const hits = searchDocuments(userId, query.split(/\s+/), {
    sort: "relevance",
    limit: SEARCH_LIMIT,
  });
  if (hits.length === 0) {
    return [];
  }

  // The index already filters by reader; filtering again means a stale index
  // row can never show another reader's article, and rows of deleted articles
  // drop out.
  const rows = await prisma.article.findMany({
    select: cardArticleSelect,
    where: { id: { in: hits.map((hit) => hit.articleId) }, userId },
  });
  const byId = new Map(rows.map((row) => [row.id, toCardArticle(row)]));

  return hits.flatMap((hit) => byId.get(hit.articleId) ?? []);
};

/**
 * One of the reader's articles of any status, with the language it is written
 * in where that is known. Another reader's article is null like a missing one.
 */
export const getArticle = async (
  userId: string,
  articleId: number,
): Promise<{ article: CardArticle; language: string | null } | null> => {
  const row = await prisma.article.findUnique({
    select: { ...cardArticleSelect, language: true },
    where: { id: articleId, userId },
  });

  return row && { article: toCardArticle(row), language: row.language };
};

/**
 * Marks or unmarks one of the reader's articles as starred, leaving its
 * status and `statusChangedAt` be. Another reader's article fails like a
 * missing one.
 */
export const setArticleStarred = async (
  userId: string,
  articleId: number,
  starred: boolean,
) =>
  prisma.article.update({
    where: { id: articleId, userId },
    data: { starred },
  });
