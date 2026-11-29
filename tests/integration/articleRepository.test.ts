import type { ArticleStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import {
  type ArticleScope,
  type ArticleView,
  countArticles,
  countArticlesByFeed,
  listArticles,
  searchArticles,
  setArticleArchived,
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
  archived?: boolean;
}

/**
 * Within each view, publication and status-change days run in opposite
 * orders, so the expected order shows which of the two the view sorts by.
 */
const fixtures: Fixture[] = [
  { title: "unread old", status: "UNREAD", published: 1, statusChanged: 18 },
  { title: "unread new", status: "UNREAD", published: 10, statusChanged: 11 },
  {
    title: "unread archived",
    status: "UNREAD",
    published: 5,
    statusChanged: 14,
    archived: true,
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
    title: "dismissed archived",
    status: "DISMISSED",
    published: 4,
    statusChanged: 22,
    archived: true,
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
      archived: fixture.archived ?? false,
    });
  }
  return feed;
};

/** Each view's articles, in order; every other fixture is left out. */
const expected: Record<Exclude<ArticleView, "all">, string[]> = {
  inbox: [
    "unread new",
    "unread archived",
    "unread old",
    "later old",
    "later new",
  ],
  readLater: ["later old", "later new"],
  archived: ["unread archived", "dismissed archived"],
  filtered: ["filtered last", "filtered first"],
  history: ["dismissed last", "dismissed archived", "dismissed first"],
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
    const articles = await listArticles(userId, view);

    expect(articles.map((article) => article.title)).toEqual(titles);
  });

  it("counts its articles", async () => {
    expect(await countArticles(userId, view)).toBe(titles.length);
  });
});

describe.each([
  ["filtered", "FILTERED"],
  ["history", "DISMISSED"],
] as const)("the %s view", (view, status) => {
  it("lists the 50 most recent but counts them all", async () => {
    const feed = await createFeed({ userId });
    for (let n = 1; n <= 51; n++) {
      await createArticle({
        userId,
        feedId: feed.id,
        title: `extra ${n}`,
        status,
        statusChangedAt: new Date(Date.UTC(2027, 0, 1, 0, n)),
      });
    }

    const articles = await listArticles(userId, view);

    expect(articles).toHaveLength(50);
    expect(articles[0].title).toBe("extra 51");
    expect(articles.at(-1)?.title).toBe("extra 2");
    expect(await countArticles(userId, view)).toBe(51 + expected[view].length);
  });

  it("lists at most 50 of one feed's articles", async () => {
    const feed = await createFeed({ userId });
    for (let n = 1; n <= 51; n++) {
      await createArticle({ userId, feedId: feed.id, status });
    }

    expect(await listArticles(userId, view, { feedId: feed.id })).toHaveLength(
      50,
    );
  });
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
        "unread archived",
        "dismissed archived",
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
      const articles = await listArticles(userId, view, scope());

      expect(articles.map((article) => article.title)).toEqual(titles);
    },
  );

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
  const [article] = await listArticles(userId, "inbox");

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

describe("setArticleArchived", () => {
  it("archives and unarchives without moving statusChangedAt", async () => {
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

    await setArticleArchived(userId, article.id, true);
    expect(await reload()).toMatchObject({
      archived: true,
      status: "DISMISSED",
      statusChangedAt: dismissedAt,
    });

    await setArticleArchived(userId, article.id, false);
    expect((await reload()).archived).toBe(false);
  });

  it("refuses another reader's article", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
    });

    await expect(setArticleArchived(userId, theirs.id, true)).rejects.toThrow();
    expect(
      (await prisma.article.findUniqueOrThrow({ where: { id: theirs.id } }))
        .archived,
    ).toBe(false);
  });
});
