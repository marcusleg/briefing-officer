import type { ArticleStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import {
  type ArticleView,
  countArticles,
  listArticles,
  setArticleArchived,
} from "@/lib/repository/articleRepository";
import { beforeEach, describe, expect, it } from "vitest";
import { createArticle, createFeed, createUser } from "../helpers/factories";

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

const createFixtures = async (userId: string, prefix = "") => {
  const feed = await createFeed({ userId });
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
};

/** Each view's articles, in order; every other fixture is left out. */
const expected: Record<ArticleView, string[]> = {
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

beforeEach(async () => {
  userId = (await createUser()).id;
  await createFixtures(userId);
  // Another reader with an article in every view, none of which may show up.
  await createFixtures((await createUser()).id, "someone else's ");
});

describe.each(Object.entries(expected) as [ArticleView, string[]][])(
  "the %s view",
  (view, titles) => {
    it("lists exactly its articles, in order", async () => {
      const articles = await listArticles(userId, view);

      expect(articles.map((article) => article.title)).toEqual(titles);
    });

    it("counts its articles", async () => {
      expect(await countArticles(userId, view)).toBe(titles.length);
    });
  },
);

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
