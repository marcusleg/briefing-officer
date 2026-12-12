import type { ArticleStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import {
  type ArticlePage,
  type ArticleScope,
  type ArticleView,
  countArticles,
  countArticlesByFeed,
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
    await indexed("Volcano", { text: "lava" });
    await indexed("Volcano", { text: "lava island" });

    const articles = await searchArticles(userId, "volcano  island");

    expect(articles.map((article) => article.scrape?.textContent)).toEqual([
      "lava island",
      "lava",
    ]);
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

  it("includes the feed, lead and scrape the article card renders", async () => {
    await indexed("Volcano", { lead: "Lava", text: "Ash" });

    const [article] = await searchArticles(userId, "volcano");

    expect(article.feed.id).toBe(feedId);
    expect(article.lead?.text).toBe("Lava");
    expect(article.scrape?.textContent).toBe("Ash");
  });

  it("finds nothing for an empty query", async () => {
    await indexed("Volcano");

    expect(await searchArticles(userId, "  ")).toEqual([]);
  });
});

it("includes the feed, lead and scrape the article card renders", async () => {
  const {
    articles: [article],
  } = await listArticles(userId, "inbox");

  expect(article.feed.userId).toBe(userId);
  expect(article).toHaveProperty("lead", null);
  expect(article).toHaveProperty("scrape", null);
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
