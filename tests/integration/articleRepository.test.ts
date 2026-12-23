import type { ArticleStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import {
  type ArticlePage,
  type ArticleScope,
  type ArticleView,
  countArticles,
  countArticlesByFeed,
  getArticle,
  listArticles,
  type PageRequest,
  searchArticles,
  setArticleStarred,
} from "@/lib/repository/articleRepository";
import { indexArticle } from "@/lib/search/articleIndexing";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createArticle,
  createCategory,
  createFeed,
  createUser,
} from "../helpers/factories";

const day = (n: number) => new Date(Date.UTC(2026, 8, n));

interface Fixture {
  title: string;
  status: ArticleStatus;
  published: number;
  statusChanged: number;
  starred?: boolean;
}

/**
 * Within each view, publication and status-change days run in opposite
 * orders, so the expected order shows which of the two the view sorts by.
 */
const fixtures: Fixture[] = [
  { title: "unread old", status: "UNREAD", published: 1, statusChanged: 18 },
  { title: "unread new", status: "UNREAD", published: 10, statusChanged: 11 },
  {
    title: "unread starred",
    status: "UNREAD",
    published: 5,
    statusChanged: 14,
    starred: true,
  },
  { title: "later old", status: "READ_LATER", published: 2, statusChanged: 17 },
  {
    title: "later new",
    status: "READ_LATER",
    published: 20,
    statusChanged: 16,
  },
  {
    title: "dismissed first",
    status: "DISMISSED",
    published: 15,
    statusChanged: 21,
  },
  {
    title: "dismissed last",
    status: "DISMISSED",
    published: 3,
    statusChanged: 25,
  },
  {
    title: "dismissed starred",
    status: "DISMISSED",
    published: 4,
    statusChanged: 22,
    starred: true,
  },
  {
    title: "filtered first",
    status: "FILTERED",
    published: 12,
    statusChanged: 23,
  },
  {
    title: "filtered last",
    status: "FILTERED",
    published: 6,
    statusChanged: 24,
  },
];

const createFixtures = async (
  userId: string,
  prefix = "",
  feedCategoryId: number | null = null,
) => {
  const feed = await createFeed({ userId, feedCategoryId });
  for (const fixture of fixtures) {
    await createArticle({
      userId,
      feedId: feed.id,
      title: prefix + fixture.title,
      status: fixture.status,
      publicationDate: day(fixture.published),
      statusChangedAt: day(fixture.statusChanged),
      starred: fixture.starred ?? false,
    });
  }
  return feed;
};

/** Each view's articles, in order; every other fixture is left out. */
const expected: Record<Exclude<ArticleView, "all">, string[]> = {
  inbox: [
    "unread new",
    "unread starred",
    "unread old",
    "later old",
    "later new",
  ],
  unread: ["unread new", "unread starred", "unread old"],
  readLater: ["later old", "later new"],
  starred: ["unread starred", "dismissed starred"],
  filtered: ["filtered last", "filtered first"],
  history: ["dismissed last", "dismissed starred", "dismissed first"],
};

let userId: string;
let feedId: number;
let categoryId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  categoryId = (await createCategory({ userId })).id;
  feedId = (await createFixtures(userId, "", categoryId)).id;
  // Another reader with an article in every view, none of which may show up.
  await createFixtures((await createUser()).id, "someone else's ");
});

describe.each(
  Object.entries(expected) as [Exclude<ArticleView, "all">, string[]][],
)("the %s view", (view, titles) => {
  it("lists exactly its articles, in order", async () => {
    const { articles } = await listArticles(userId, view);

    expect(articles.map((article) => article.title)).toEqual(titles);
  });

  it("counts its articles", async () => {
    expect(await countArticles(userId, view)).toBe(titles.length);
  });
});

interface PagedFixture {
  /** Creates one of the view's articles, sorted by `at`. */
  create: (feedId: number, at: Date) => Promise<{ id: number }>;
  /** Takes an article out of the view. */
  remove: (articleId: number) => Promise<unknown>;
}

const minute = (n: number) => new Date(Date.UTC(2027, 0, 1, 0, n));

const pagedFixtures: Record<
  Exclude<ArticleView, "inbox" | "unread" | "readLater">,
  PagedFixture
> = {
  starred: {
    create: (feedId, at) =>
      createArticle({ userId, feedId, starred: true, publicationDate: at }),
    remove: (id) =>
      prisma.article.update({ where: { id }, data: { starred: false } }),
  },
  filtered: {
    create: (feedId, at) =>
      createArticle({
        userId,
        feedId,
        status: "FILTERED",
        statusChangedAt: at,
      }),
    remove: (id) =>
      prisma.article.update({ where: { id }, data: { status: "UNREAD" } }),
  },
  history: {
    create: (feedId, at) =>
      createArticle({
        userId,
        feedId,
        status: "DISMISSED",
        statusChangedAt: at,
      }),
    remove: (id) =>
      prisma.article.update({ where: { id }, data: { status: "UNREAD" } }),
  },
  all: {
    create: (feedId, at) =>
      createArticle({ userId, feedId, publicationDate: at }),
    remove: (id) => prisma.article.delete({ where: { id } }),
  },
};

describe.each(Object.entries(pagedFixtures) as [ArticleView, PagedFixture][])(
  "paging the %s view",
  (view, { create, remove }) => {
    let scope: ArticleScope;
    /** The feed's articles in the view's order: newest first, then by id. */
    let ids: number[];

    const list = (page?: PageRequest) =>
      listArticles(userId, view, { scope, page });
    const idsOf = ({ articles }: ArticlePage) =>
      articles.map((article) => article.id);

    beforeEach(async () => {
      const feed = await createFeed({ userId });
      scope = { feedId: feed.id };
      // 120 articles, three to a sort value, so ties straddle page boundaries.
      const created: { id: number; at: number }[] = [];
      for (let n = 0; n < 120; n++) {
        const at = Math.floor(n / 3);
        created.push({ id: (await create(feed.id, minute(at))).id, at });
      }
      ids = created
        .sort((a, b) => b.at - a.at || b.id - a.id)
        .map(({ id }) => id);
    });

    it("lists every article once, 50 to a page, counting them all", async () => {
      const first = await list();
      const second = await list(first.older);
      const third = await list(second.older);

      expect([idsOf(first), idsOf(second), idsOf(third)]).toEqual([
        ids.slice(0, 50),
        ids.slice(50, 100),
        ids.slice(100),
      ]);
      expect([first.total, second.total, third.total]).toEqual([120, 120, 120]);
      expect(first.newer).toBeUndefined();
      expect(third.older).toBeUndefined();
    });

    it("lists the same page again for the same request", async () => {
      const { older } = await list();

      expect(idsOf(await list(older))).toEqual(idsOf(await list(older)));
    });

    it("returns to exactly the page before with Newer", async () => {
      const first = await list();
      const second = await list(first.older);
      const third = await list(second.older);

      expect(second.newer).toEqual({});
      expect(idsOf(await list(second.newer))).toEqual(idsOf(first));
      expect(idsOf(await list(third.newer))).toEqual(idsOf(second));
    });

    it("neither skips nor repeats an article when one leaves page one", async () => {
      await remove((await list()).articles[10].id);

      const first = await list();
      const second = await list(first.older);

      const remaining = ids.filter((_, index) => index !== 10);
      expect([...idsOf(first), ...idsOf(second)]).toEqual(
        remaining.slice(0, 100),
      );
    });

    it("lists the first page for Newer when less than a page is newer", async () => {
      const second = await list((await list()).older);
      const third = await list(second.older);
      for (const id of ids.slice(0, 60)) {
        await remove(id);
      }

      expect(idsOf(await list(third.newer))).toEqual(ids.slice(60, 110));
    });

    it.each(["", "garbage", "12_", "_3", "1.5_3", "99999999999999999_1"])(
      "lists the first page for the malformed cursor %j",
      async (cursor) => {
        const first = idsOf(await list());

        expect(idsOf(await list({ older: cursor }))).toEqual(first);
        expect(idsOf(await list({ newer: cursor }))).toEqual(first);
      },
    );

    it("lists the first page for a cursor beyond the last article", async () => {
      expect(idsOf(await list({ older: "0_0" }))).toEqual(ids.slice(0, 50));
    });
  },
);

it("pages the History view across all the reader's feeds", async () => {
  const feed = await createFeed({ userId });
  for (let n = 0; n < 60; n++) {
    await createArticle({
      userId,
      feedId: feed.id,
      status: "DISMISSED",
      statusChangedAt: new Date(Date.UTC(2027, 0, 1, 0, n)),
    });
  }

  const first = await listArticles(userId, "history");
  const second = await listArticles(userId, "history", { page: first.older });

  expect(first.articles).toHaveLength(50);
  expect(second.articles.map((article) => article.title).slice(-3)).toEqual(
    expected.history,
  );
  expect(second.total).toBe(60 + expected.history.length);
  expect(second.older).toBeUndefined();
});

describe("narrowed to a feed or category", () => {
  let otherFeedId: number;

  beforeEach(async () => {
    // The reader's second, uncategorized feed, none of whose articles may
    // show up in the first feed's or the category's lists.
    otherFeedId = (await createFixtures(userId, "other feed's ")).id;
  });

  const scoped: [string, ArticleView, () => ArticleScope, string[]][] = [
    ["a feed's inbox", "inbox", () => ({ feedId }), expected.inbox],
    [
      "a feed's All articles",
      "all",
      () => ({ feedId }),
      [
        "later new",
        "dismissed first",
        "filtered first",
        "unread new",
        "filtered last",
        "unread starred",
        "dismissed starred",
        "dismissed last",
        "later old",
        "unread old",
      ],
    ],
    [
      "a feed's Read Later",
      "readLater",
      () => ({ feedId }),
      expected.readLater,
    ],
    ["a feed's Dismissed", "history", () => ({ feedId }), expected.history],
    ["a feed's Filtered", "filtered", () => ({ feedId }), expected.filtered],
    ["a category's inbox", "inbox", () => ({ categoryId }), expected.inbox],
  ];

  it.each(scoped)(
    "%s lists exactly its articles, in order",
    async (_, view, scope, titles) => {
      const { articles } = await listArticles(userId, view, {
        scope: scope(),
      });

      expect(articles.map((article) => article.title)).toEqual(titles);
    },
  );

  it("counts each of the reader's feeds' unread articles", async () => {
    const counts = await countArticlesByFeed(userId, "unread");

    expect(counts).toEqual(
      new Map([
        [feedId, expected.unread.length],
        [otherFeedId, expected.unread.length],
      ]),
    );
  });

  it("counts each of the reader's feeds' inbox", async () => {
    const counts = await countArticlesByFeed(userId, "inbox");

    expect(counts).toEqual(
      new Map([
        [feedId, expected.inbox.length],
        [otherFeedId, expected.inbox.length],
      ]),
    );
  });
});

describe("searchArticles", () => {
  const indexed = async (
    title: string,
    {
      lead,
      text = "",
      status,
      owner,
    }: {
      lead?: string;
      text?: string;
      status?: ArticleStatus;
      owner?: string;
    } = {},
  ) => {
    const article = await createArticle({
      userId: owner ?? userId,
      feedId: owner ? (await createFeed({ userId: owner })).id : feedId,
      title,
      status,
    });
    await prisma.articleScrape.create({
      data: { articleId: article.id, textContent: text, author: "" },
    });
    if (lead) {
      await prisma.articleLead.create({
        data: { articleId: article.id, text: lead },
      });
    }
    await indexArticle(article.id);
    return article;
  };

  it("finds articles by title, lead and text, ranked by the index", async () => {
    await indexed("Weather report", { text: "Volcano ash over the city" });
    await indexed("Volcano erupts");
    await indexed("Island news", { lead: "A volcano woke up" });
    await indexed("Unrelated", { text: "Nothing to see" });

    const articles = await searchArticles(userId, "volcano");

    expect(articles.map((article) => article.title)).toEqual([
      "Volcano erupts",
      "Island news",
      "Weather report",
    ]);
  });

  it("ranks articles matching more of the query's words higher", async () => {
    const one = await indexed("Volcano", { text: "lava" });
    const both = await indexed("Volcano", { text: "lava island" });

    const articles = await searchArticles(userId, "volcano  island");

    expect(articles.map((article) => article.id)).toEqual([both.id, one.id]);
  });

  it("finds articles of any status", async () => {
    await indexed("Volcano dismissed", { status: "DISMISSED" });
    await indexed("Volcano filtered", { status: "FILTERED" });

    const articles = await searchArticles(userId, "volcano");

    expect(articles).toHaveLength(2);
  });

  it("leaves out another reader's articles", async () => {
    await indexed("Volcano", { owner: (await createUser()).id });

    expect(await searchArticles(userId, "volcano")).toEqual([]);
  });

  it("finds nothing for an empty query", async () => {
    await indexed("Volcano");

    expect(await searchArticles(userId, "  ")).toEqual([]);
  });
});

describe("the article a card renders", () => {
  /** Creates the only article of a new feed, starred so every read finds it. */
  const createOnly = async ({
    author = null,
    scrape,
    lead,
  }: {
    author?: string | null;
    scrape?: { textContent: string; author: string };
    lead?: string;
  }) => {
    const feed = await createFeed({ userId, title: "Volcano Watch" });
    return prisma.article.create({
      data: {
        userId,
        feedId: feed.id,
        title: "Volcano erupts",
        link: "https://example.com/volcano",
        commentsLink: "https://example.com/volcano/comments",
        description: "The feed's description",
        content: "The feed's content",
        language: "en",
        publicationDate: day(1),
        starred: true,
        filterReason: "Off topic",
        author,
        scrape: scrape && { create: scrape },
        lead: lead === undefined ? undefined : { create: { text: lead } },
      },
    });
  };

  /** The article as its feed's inbox lists it. */
  const listed = async (options: Parameters<typeof createOnly>[0]) => {
    const { feedId } = await createOnly(options);
    const { articles } = await listArticles(userId, "inbox", {
      scope: { feedId },
    });
    expect(articles).toHaveLength(1);
    return articles[0];
  };

  const reads: [
    string,
    (article: { id: number; feedId: number }) => Promise<unknown>,
  ][] = [
    [
      "a whole view",
      async ({ feedId }) =>
        (await listArticles(userId, "inbox", { scope: { feedId } })).articles,
    ],
    [
      "a paged view",
      async ({ feedId }) =>
        (await listArticles(userId, "starred", { scope: { feedId } })).articles,
    ],
    ["a search", () => searchArticles(userId, "volcano")],
    [
      "a single article",
      async ({ id }) => [(await getArticle(userId, id))?.article],
    ],
  ];

  it.each(reads)(
    "holds what the card needs and no Article Text, from %s",
    async (_, read) => {
      const article = await createOnly({
        scrape: { textContent: "ash ".repeat(700), author: "Jane Doe" },
        lead: "A volcano woke up.",
      });
      await indexArticle(article.id);

      // Strict, so that a field added to the shape has to be added here.
      expect(await read(article)).toStrictEqual([
        {
          id: article.id,
          title: "Volcano erupts",
          link: "https://example.com/volcano",
          commentsLink: "https://example.com/volcano/comments",
          publicationDate: day(1),
          status: "UNREAD",
          starred: true,
          filterReason: "Off topic",
          feed: { id: article.feedId, title: "Volcano Watch" },
          author: "Jane Doe",
          lead: "A volcano woke up.",
          hasText: true,
          readingTime: "4 min read",
        },
      ]);
    },
  );

  it("has no lead, text or reading time before it is scraped", async () => {
    expect(await listed({})).toMatchObject({
      lead: null,
      hasText: false,
      readingTime: null,
    });
  });

  it("has a reading time but no text when the scrape found none", async () => {
    expect(
      await listed({ scrape: { textContent: "", author: "" } }),
    ).toMatchObject({ hasText: false, readingTime: "0 min read" });
  });

  it.each([
    ["prefers the feed's author", "Jane Doe", "By Someone", "Jane Doe"],
    ["falls back to the scraped byline", null, "By Someone", "By Someone"],
    ["ignores a blank feed author", "   ", "By Someone", "By Someone"],
    ["treats an empty scraped byline as none", null, "", null],
  ])("%s", async (_, author, byline, shown) => {
    const article = await listed({
      author,
      scrape: { textContent: "Ash", author: byline },
    });

    expect(article.author).toBe(shown);
  });

  it("has no author when neither the feed nor a scrape names one", async () => {
    expect((await listed({})).author).toBeNull();
  });
});

describe("getArticle", () => {
  it("returns the language the article is written in", async () => {
    const { id } = await createArticle({ userId, feedId });
    expect((await getArticle(userId, id))?.language).toBeNull();

    await prisma.article.update({ where: { id }, data: { language: "de" } });
    expect((await getArticle(userId, id))?.language).toBe("de");
  });

  it("finds neither a missing article nor another reader's", async () => {
    const other = await createUser();
    const theirs = await createArticle({
      userId: other.id,
      feedId: (await createFeed({ userId: other.id })).id,
    });

    expect(await getArticle(userId, theirs.id)).toBeNull();
    expect(await getArticle(userId, 987_654)).toBeNull();
  });
});

it("enforces the unique (userId, feedId, link) constraint", async () => {
  const feed = await createFeed({ userId });
  const link = "https://example.com/dup";
  await createArticle({ userId, feedId: feed.id, link });

  await expect(
    createArticle({ userId, feedId: feed.id, link }),
  ).rejects.toThrow();
});

describe("setArticleStarred", () => {
  it("stars and unstars without moving statusChangedAt", async () => {
    const feed = await createFeed({ userId });
    const dismissedAt = new Date("2026-01-01T00:00:00.000Z");
    const article = await createArticle({
      userId,
      feedId: feed.id,
      status: "DISMISSED",
      statusChangedAt: dismissedAt,
    });
    const reload = () =>
      prisma.article.findUniqueOrThrow({ where: { id: article.id } });

    await setArticleStarred(userId, article.id, true);
    expect(await reload()).toMatchObject({
      starred: true,
      status: "DISMISSED",
      statusChangedAt: dismissedAt,
    });

    await setArticleStarred(userId, article.id, false);
    expect((await reload()).starred).toBe(false);
  });

  it("refuses another reader's article", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
    });

    await expect(setArticleStarred(userId, theirs.id, true)).rejects.toThrow();
    expect(
      (await prisma.article.findUniqueOrThrow({ where: { id: theirs.id } }))
        .starred,
    ).toBe(false);
  });
});
