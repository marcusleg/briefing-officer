import {
  dismissArticle,
  dismissArticlesOlderThanXDays,
  markArticleAsNotInteresting,
  markArticleAsReadLater,
  markArticleAsUnread,
  starArticle,
  undoArticleStatusChange,
  unstarArticle,
} from "@/app/feed/article-actions";
import prisma from "@/lib/prismaClient";
import { getUserId } from "@/lib/repository/userRepository";
import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  createCategory,
  createFeed,
  createUser,
} from "../helpers/factories";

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

describe("article actions", () => {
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

  it("stars and unstars an article", async () => {
    const article = await createArticle({ userId, feedId });

    await starArticle(article.id);
    expect((await reload(article.id)).starred).toBe(true);

    await unstarArticle(article.id);
    expect((await reload(article.id)).starred).toBe(false);
  });

  it("refreshes the same lists for a star as for a status change", async () => {
    const article = await createArticle({ userId, feedId });
    const refreshedBy = async (
      act: (articleId: number) => Promise<unknown>,
    ) => {
      vi.mocked(revalidatePath).mockClear();
      await act(article.id);
      return vi.mocked(revalidatePath).mock.calls;
    };

    const byStatusChange = await refreshedBy(dismissArticle);

    expect(byStatusChange).toEqual([["/feed", "layout"]]);
    expect(await refreshedBy(starArticle)).toEqual(byStatusChange);
    expect(await refreshedBy(unstarArticle)).toEqual(byStatusChange);
  });

  it("refreshes no list for Not Interested, but does for its undo", async () => {
    const article = await createArticle({ userId, feedId });

    await markArticleAsNotInteresting(article.id);
    expect(revalidatePath).not.toHaveBeenCalled();

    await undoArticleStatusChange(article.id, "UNREAD");
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/feed", "layout");
  });
});

describe("article actions ownership", () => {
  // Every export of a "use server" module is an endpoint a client can call
  // with any argument, so an article id alone must never be enough to change
  // someone else's article.
  it.each([
    ["dismissArticle", dismissArticle],
    ["markArticleAsReadLater", markArticleAsReadLater],
    ["markArticleAsNotInteresting", markArticleAsNotInteresting],
    ["markArticleAsUnread", markArticleAsUnread],
    ["starArticle", starArticle],
    ["unstarArticle", unstarArticle],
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
      starred: true,
    });

    await expect(act(theirs.id)).rejects.toThrow();

    const untouched = await prisma.article.findUniqueOrThrow({
      where: { id: theirs.id },
    });
    expect(untouched.status).toBe("READ_LATER");
    expect(untouched.starred).toBe(true);
    expect(untouched.statusChangedAt.getTime()).toBe(
      theirs.statusChangedAt.getTime(),
    );
  });

  it.each(["feed", "category"])(
    "dismissArticlesOlderThanXDays leaves someone else's %s alone",
    async (kind) => {
      const other = await createUser();
      const category = await createCategory({ userId: other.id });
      const otherFeed = await createFeed({
        userId: other.id,
        feedCategoryId: category.id,
      });
      const theirs = await createArticle({
        userId: other.id,
        feedId: otherFeed.id,
        publicationDate: new Date("2020-01-01T00:00:00.000Z"),
      });
      const scope =
        kind === "feed"
          ? { feedId: otherFeed.id }
          : { categoryId: category.id };

      expect(await dismissArticlesOlderThanXDays(scope, 1)).toBe(0);

      const untouched = await prisma.article.findUniqueOrThrow({
        where: { id: theirs.id },
      });
      expect(untouched.status).toBe("UNREAD");
    },
  );
});
