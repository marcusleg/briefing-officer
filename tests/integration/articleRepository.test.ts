import prisma from "@/lib/prismaClient";
import {
  archiveArticle,
  dismissArticle,
  dismissArticlesOlderThanXDays,
  markArticleAsNotInteresting,
  markArticleAsReadLater,
  markArticleAsUnread,
  unarchiveArticle,
  undoArticleStatusChange,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createArticle, createFeed, createUser } from "../helpers/factories";

vi.mock("@/lib/repository/userRepository", () => ({
  getUserId: vi.fn(),
}));

let userId: string;
let feedId: number;

const reload = (id: number) =>
  prisma.article.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  const user = await createUser();
  userId = user.id;
  vi.mocked(getUserId).mockResolvedValue(userId);
  const feed = await createFeed({ userId });
  feedId = feed.id;
});

describe("articleRepository", () => {
  // The rules behind these actions are tested in triage.test.ts; these check
  // that the actions act for the signed-in reader and hand undo what it needs.
  it("returns the status the article held, which undo puts back", async () => {
    const article = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
    });

    expect(await markArticleAsReadLater(article.id)).toBe("DISMISSED");
    await undoArticleStatusChange(article.id, "DISMISSED");

    expect((await reload(article.id)).status).toBe("DISMISSED");
  });

  it("files a reader rejection as FILTERED with a reason", async () => {
    const article = await createArticle({ userId, feedId });

    expect(await markArticleAsNotInteresting(article.id)).toBe("UNREAD");

    const updated = await reload(article.id);
    expect(updated.status).toBe("FILTERED");
    expect(updated.filterReason).toBe("You marked this as not interested.");
  });

  it("archives and unarchives an article", async () => {
    const article = await createArticle({ userId, feedId });

    await archiveArticle(article.id);
    expect(
      (await prisma.article.findUniqueOrThrow({ where: { id: article.id } }))
        .archived,
    ).toBe(true);

    await unarchiveArticle(article.id);
    expect(
      (await prisma.article.findUniqueOrThrow({ where: { id: article.id } }))
        .archived,
    ).toBe(false);
  });

  it("enforces the unique (userId, feedId, link) constraint", async () => {
    await createArticle({ userId, feedId, link: "https://example.com/dup" });
    await expect(
      createArticle({ userId, feedId, link: "https://example.com/dup" }),
    ).rejects.toThrow();
  });

  it("orders dismissed articles most recently dismissed first", async () => {
    const oldest = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    const newest = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: new Date("2026-03-01T00:00:00.000Z"),
    });
    const middle = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: new Date("2026-02-01T00:00:00.000Z"),
    });
    await createArticle({ userId, feedId, status: "UNREAD" });
    await createArticle({ userId, feedId, status: "READ_LATER" });

    const history = await prisma.article.findMany({
      where: { status: "DISMISSED", userId },
      orderBy: { statusChangedAt: "desc" },
    });

    expect(history.map((a) => a.id)).toEqual([newest.id, middle.id, oldest.id]);
  });

  it("does not move statusChangedAt when only archived changes", async () => {
    const dismissedAtTime = new Date("2026-01-01T00:00:00.000Z");
    const article = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: dismissedAtTime,
    });

    await archiveArticle(article.id);

    const updated = await prisma.article.findUniqueOrThrow({
      where: { id: article.id },
    });
    expect(updated.statusChangedAt.getTime()).toBe(dismissedAtTime.getTime());
  });
});

describe("articleRepository ownership", () => {
  // Every export of a "use server" module is an endpoint a client can call
  // with any argument, so an article id alone must never be enough to change
  // someone else's article.
  it.each([
    ["dismissArticle", dismissArticle],
    ["markArticleAsReadLater", markArticleAsReadLater],
    ["markArticleAsNotInteresting", markArticleAsNotInteresting],
    ["markArticleAsUnread", markArticleAsUnread],
    ["archiveArticle", archiveArticle],
    ["unarchiveArticle", unarchiveArticle],
    [
      "undoArticleStatusChange",
      (id: number) => undoArticleStatusChange(id, "DISMISSED"),
    ],
  ])("%s refuses an article that belongs to someone else", async (_, act) => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
      status: "READ_LATER",
      archived: true,
    });

    await expect(act(theirs.id)).rejects.toThrow();

    const untouched = await prisma.article.findUniqueOrThrow({
      where: { id: theirs.id },
    });
    expect(untouched.status).toBe("READ_LATER");
    expect(untouched.archived).toBe(true);
    expect(untouched.statusChangedAt.getTime()).toBe(
      theirs.statusChangedAt.getTime(),
    );
  });

  it("dismissArticlesOlderThanXDays leaves someone else's feed alone", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
      publicationDate: new Date("2020-01-01T00:00:00.000Z"),
    });

    expect(await dismissArticlesOlderThanXDays(otherFeed.id, 1)).toBe(0);

    const untouched = await prisma.article.findUniqueOrThrow({
      where: { id: theirs.id },
    });
    expect(untouched.status).toBe("UNREAD");
  });
});
