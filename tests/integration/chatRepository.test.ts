import {
  getArticleSources,
  getArticlesForStatusChange,
} from "@/lib/repository/chatRepository";
import { beforeEach, describe, expect, it } from "vitest";
import { createArticle, createFeed, createUser } from "../helpers/factories";

let userId: string;
let feedId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  feedId = (await createFeed({ userId, title: "Markets Daily" })).id;
});

describe("getArticlesForStatusChange", () => {
  it("returns the reader's articles in the order asked, with feed, date and status", async () => {
    const first = await createArticle({
      userId,
      feedId,
      title: "First",
      publicationDate: new Date("2026-04-25T09:00:00Z"),
      status: "DISMISSED",
    });
    const second = await createArticle({ userId, feedId, title: "Second" });

    const result = await getArticlesForStatusChange(userId, [
      second.id,
      first.id,
    ]);

    expect(result.notFound).toBe(0);
    expect(result.articles.map((a) => a.title)).toEqual(["Second", "First"]);
    expect(result.articles[1]).toEqual({
      id: first.id,
      title: "First",
      feed: "Markets Daily",
      published: "2026-04-25",
      status: "DISMISSED",
    });
  });

  it("counts another user's and missing articles as not found", async () => {
    const otherUserId = (await createUser()).id;
    const otherFeedId = (await createFeed({ userId: otherUserId })).id;
    const foreign = await createArticle({
      userId: otherUserId,
      feedId: otherFeedId,
      title: "Secret",
    });

    const result = await getArticlesForStatusChange(userId, [
      foreign.id,
      999_999,
    ]);

    expect(result).toEqual({ articles: [], notFound: 2 });
  });

  it("ignores duplicates and anything that is not an integer id", async () => {
    const article = await createArticle({ userId, feedId });

    const result = await getArticlesForStatusChange(userId, [
      article.id,
      article.id,
      1.5,
      "7" as unknown as number,
    ]);

    expect(result.articles).toHaveLength(1);
    expect(result.notFound).toBe(0);
  });

  it("looks at no more than 50 ids", async () => {
    const ids = Array.from({ length: 60 }, (_, index) => 900_000 + index);

    const result = await getArticlesForStatusChange(userId, ids);

    expect(result.notFound).toBe(50);
  });
});

describe("getArticleSources", () => {
  it("returns the source URLs of the reader's articles by id", async () => {
    const first = await createArticle({
      userId,
      feedId,
      link: "https://news.example/first",
    });
    const second = await createArticle({
      userId,
      feedId,
      link: "http://news.example/second",
    });

    expect(
      await getArticleSources(userId, [first.id, second.id, first.id]),
    ).toEqual({
      [first.id]: "https://news.example/first",
      [second.id]: "http://news.example/second",
    });
  });

  it("leaves out other readers' articles and missing ones", async () => {
    const otherUserId = (await createUser()).id;
    const otherFeedId = (await createFeed({ userId: otherUserId })).id;
    const foreign = await createArticle({
      userId: otherUserId,
      feedId: otherFeedId,
    });

    expect(await getArticleSources(userId, [foreign.id, 987_654])).toEqual({});
  });

  it("still answers when an id no article can have is among them", async () => {
    const article = await createArticle({
      userId,
      feedId,
      link: "https://news.example/a",
    });

    expect(
      await getArticleSources(userId, [article.id, 1e23, -1, 1.5]),
    ).toEqual({
      [article.id]: "https://news.example/a",
    });
  });

  it("returns each link as the browser will read it", async () => {
    const article = await createArticle({
      userId,
      feedId,
      link: "HTTPS://News.Example/a b",
    });

    expect(await getArticleSources(userId, [article.id])).toEqual({
      [article.id]: "https://news.example/a%20b",
    });
  });

  it("leaves out links that are not web addresses", async () => {
    // A feed controls its articles' links; the chat opens what this returns.
    const script = await createArticle({
      userId,
      feedId,
      link: "javascript:alert(1)",
    });
    const relative = await createArticle({ userId, feedId, link: "/local" });

    expect(await getArticleSources(userId, [script.id, relative.id])).toEqual(
      {},
    );
  });
});
