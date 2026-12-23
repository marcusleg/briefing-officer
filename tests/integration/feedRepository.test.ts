import { FETCH_REFUSED_MESSAGE, guardedFetch } from "@/lib/network/fetchGuard";
import prisma from "@/lib/prismaClient";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCategory,
  createFeed,
  createFeedFilter,
  createUser,
} from "../helpers/factories";

import {
  addFeedFilter,
  createCategory as createCategoryForReader,
  createFeed as createFeedForReader,
  deleteCategory,
  deleteFeed,
  getCategories,
  getCategory,
  getFeed,
  getFeedFilters,
  getFeedOrThrow,
  getLastFetched,
  listFeedsByCategory,
  refreshCategoryFeeds,
  refreshFeed,
  refreshFeeds,
  removeFeedFilter,
  updateCategory,
  updateFeed,
} from "@/lib/repository/feedRepository";

vi.mock("@/lib/network/fetchGuard", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/network/fetchGuard")>();
  return { ...actual, guardedFetch: vi.fn(actual.guardedFetch) };
});

let userId: string;

const queuedRefreshes = async () =>
  (
    await prisma.job.findMany({
      where: { kind: "REFRESH_FEED" },
      orderBy: { targetId: "asc" },
    })
  ).map((job) => job.targetId);

beforeEach(async () => {
  const user = await createUser();
  userId = user.id;
});

describe("feedRepository.refreshFeed", () => {
  it("queues a refresh job for the reader's feed and returns at once", async () => {
    const feed = await createFeed({ userId, autoRefresh: false });

    await refreshFeed(userId, feed.id);

    expect(await queuedRefreshes()).toEqual([feed.id]);
    const untouched = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(untouched.lastFetched.getTime()).toBe(0);
  });

  it("refuses a feed that belongs to someone else", async () => {
    const other = await createUser();
    const feed = await createFeed({ userId: other.id });

    await expect(refreshFeed(userId, feed.id)).rejects.toThrow(
      "Feed not found",
    );
    expect(await prisma.job.count()).toBe(0);
  });
});

describe("feedRepository.refreshFeeds", () => {
  it("queues only the reader's auto-refresh feeds", async () => {
    const autoRefreshed = await createFeed({
      userId,
      autoRefresh: true,
      link: "https://example.com/on.xml",
    });
    await createFeed({
      userId,
      autoRefresh: false,
      link: "https://example.com/off.xml",
    });
    const other = await createUser();
    await createFeed({ userId: other.id, autoRefresh: true });

    await refreshFeeds(userId);

    expect(await queuedRefreshes()).toEqual([autoRefreshed.id]);
  });
});

describe("feedRepository.createFeed", () => {
  it("fetches+parses the feed link, creates the row, then queues a refresh", async () => {
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Parsed Title</title></channel></rss>`;
    vi.mocked(guardedFetch).mockResolvedValueOnce(new Response(xml));

    const result = await createFeedForReader(userId, {
      title: "",
      link: "https://example.com/new.xml",
      interests: [],
      disinterests: [],
      autoRefresh: true,
    });

    expect(result).toEqual({ ok: true });
    const created = await prisma.feed.findFirstOrThrow({ where: { userId } });
    expect(created.title).toBe("Parsed Title");
    expect(await queuedRefreshes()).toEqual([created.id]);
  });

  it.each([
    ["isn't a feed", "<!doctype html><title>Not a feed</title>"],
    [
      "has no title",
      `<rss version="2.0"><channel><link>https://example.com</link></channel></rss>`,
    ],
  ])("creates nothing when the response %s", async (_, body) => {
    vi.mocked(guardedFetch).mockResolvedValueOnce(new Response(body));

    await expect(
      createFeedForReader(userId, {
        title: "Mine",
        link: "https://example.com/new.xml",
        interests: [],
        disinterests: [],
        autoRefresh: true,
      }),
    ).rejects.toThrow("Invalid feed");

    expect(await prisma.feed.count({ where: { userId } })).toBe(0);
    expect(await queuedRefreshes()).toEqual([]);
  });

  it.each([
    "http://127.0.0.1/feed.xml",
    "http://10.1.2.3/feed.xml",
    "http://192.168.1.5/feed.xml",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/feed.xml",
    "http://[::ffff:127.0.0.1]/feed.xml",
  ])("rejects %s as a link the server won't fetch", async (link) => {
    const result = await createFeedForReader(userId, {
      title: "Internal",
      link,
      interests: [],
      disinterests: [],
      autoRefresh: true,
    });

    expect(result).toEqual({ ok: false, linkError: FETCH_REFUSED_MESSAGE });
    expect(await prisma.feed.count({ where: { userId } })).toBe(0);
    expect(await queuedRefreshes()).toEqual([]);
  });
});

describe("feedRepository.updateFeed", () => {
  it("updates fields and queues a refresh", async () => {
    const feed = await createFeed({ userId, title: "Old" });

    const result = await updateFeed(userId, feed.id, {
      title: "New",
      link: feed.link,
      interests: [],
      disinterests: [],
      autoRefresh: false,
    });

    expect(result).toEqual({ ok: true });

    const updated = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(updated.title).toBe("New");
    expect(updated.autoRefresh).toBe(false);
    expect(await queuedRefreshes()).toEqual([feed.id]);
  });

  it("drops the old icon and looks up a new one when the link changes", async () => {
    const feed = await createFeed({ userId });
    const unchanged = await createFeed({ userId });
    for (const { id } of [feed, unchanged]) {
      await prisma.feed.update({
        where: { id },
        data: {
          iconCheckedAt: new Date(),
          icon: { create: { data: Buffer.from("old"), type: "image/png" } },
        },
      });
    }
    const input = { interests: [], disinterests: [], autoRefresh: true };

    await updateFeed(userId, feed.id, {
      ...input,
      title: "Moved",
      link: "https://example.org/moved.xml",
    });
    await updateFeed(userId, unchanged.id, {
      ...input,
      title: "Renamed",
      link: unchanged.link,
    });

    expect(
      await prisma.feedIcon.findMany({ select: { feedId: true } }),
    ).toEqual([{ feedId: unchanged.id }]);
    const lookups = await prisma.job.findMany({
      where: { kind: "FETCH_FEED_ICON" },
    });
    expect(lookups.map((job) => job.targetId)).toEqual([feed.id]);
  });
});

describe("feedRepository.updateFeed with a denied link", () => {
  it("rejects the link and leaves the feed as it was", async () => {
    const feed = await createFeed({ userId, title: "Old" });

    const result = await updateFeed(userId, feed.id, {
      title: "New",
      link: "http://10.0.0.1/feed.xml",
      interests: [],
      disinterests: [],
      autoRefresh: false,
    });

    expect(result).toEqual({ ok: false, linkError: FETCH_REFUSED_MESSAGE });
    const unchanged = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(unchanged.title).toBe("Old");
    expect(unchanged.link).toBe(feed.link);
    expect(await queuedRefreshes()).toEqual([]);
  });
});

describe("feedRepository.deleteFeed", () => {
  it("deletes the feed and its articles", async () => {
    const feed = await createFeed({ userId });
    await prisma.article.create({
      data: {
        userId,
        feedId: feed.id,
        title: "A",
        link: "https://example.com/x",
        publicationDate: new Date(),
      },
    });

    await deleteFeed(userId, feed.id);

    expect(await prisma.feed.count({ where: { id: feed.id } })).toBe(0);
    expect(await prisma.article.count({ where: { feedId: feed.id } })).toBe(0);
  });

  it("leaves the reader on the page and has it updated", async () => {
    const feed = await createFeed({ userId });

    await deleteFeed(userId, feed.id);

    expect(redirect).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/feed", "layout");
  });
});

describe("feedRepository lookups of one row", () => {
  it("finds the reader's own feed and category", async () => {
    const feed = await createFeed({ userId });
    const category = await createCategory({ userId });

    expect(await getFeed(userId, feed.id)).toMatchObject({ id: feed.id });
    expect(await getFeedOrThrow(userId, feed.id)).toMatchObject({
      id: feed.id,
    });
    expect(await getCategory(userId, category.id)).toMatchObject({
      id: category.id,
    });
  });

  it("finds neither a missing feed or category nor another reader's", async () => {
    const other = await createUser();
    const theirFeed = await createFeed({ userId: other.id });
    const theirCategory = await createCategory({ userId: other.id });

    for (const feedId of [theirFeed.id, 987_654]) {
      expect(await getFeed(userId, feedId)).toBeNull();
      await expect(getFeedOrThrow(userId, feedId)).rejects.toThrow(
        "Feed not found",
      );
    }
    for (const categoryId of [theirCategory.id, 987_654]) {
      expect(await getCategory(userId, categoryId)).toBeNull();
    }
  });
});

describe("feedRepository.getLastFetched", () => {
  it("is the latest fetch of the reader's own feeds", async () => {
    const latest = new Date("2026-09-02T00:00:00Z");
    const other = await createUser();
    for (const [owner, lastFetched] of [
      [userId, new Date("2026-09-01T00:00:00Z")],
      [userId, latest],
      [other.id, new Date("2026-09-03T00:00:00Z")],
    ] as const) {
      const { id } = await createFeed({ userId: owner });
      await prisma.feed.update({ where: { id }, data: { lastFetched } });
    }

    expect(await getLastFetched(userId)).toEqual(latest);
  });

  it("is null for a reader without feeds, whatever others have", async () => {
    await createFeed({ userId: (await createUser()).id });

    expect(await getLastFetched(userId)).toBeNull();
  });
});

describe("feedRepository.listFeedsByCategory", () => {
  const names = async () =>
    (await listFeedsByCategory(userId)).map(({ category, feeds }) => [
      category?.name ?? null,
      feeds.map((feed) => feed.title),
    ]);

  it("sorts categories and feeds regardless of case, uncategorized last", async () => {
    const zoo = await createCategory({ userId, name: "Zoo" });
    await createCategory({ userId, name: "art" });
    await createFeed({ userId, title: "beta", feedCategoryId: zoo.id });
    await createFeed({ userId, title: "Gamma", feedCategoryId: zoo.id });
    await createFeed({ userId, title: "Alpha", feedCategoryId: zoo.id });
    await createFeed({ userId, title: "Loose" });

    expect(await names()).toEqual([
      ["art", []],
      ["Zoo", ["Alpha", "beta", "Gamma"]],
      [null, ["Loose"]],
    ]);
  });

  it("leaves out the uncategorized group when every feed has a category", async () => {
    const category = await createCategory({ userId, name: "News" });
    await createFeed({ userId, title: "Daily", feedCategoryId: category.id });

    expect(await names()).toEqual([["News", ["Daily"]]]);
  });

  it("lists nothing of another reader's", async () => {
    const { id: otherId } = await createUser();
    const theirs = await createCategory({ userId: otherId });
    await createFeed({ userId: otherId, feedCategoryId: theirs.id });
    await createFeed({ userId: otherId });

    expect(await names()).toEqual([]);
  });
});

describe("feedRepository categories", () => {
  it("creates and lists categories alphabetically", async () => {
    await createCategoryForReader(userId, { name: "Zeta" });
    await createCategoryForReader(userId, { name: "Alpha" });

    const categories = await getCategories(userId);
    expect(categories.map((c) => c.name)).toEqual(["Alpha", "Zeta"]);
  });

  it("updates a category name", async () => {
    const category = await createCategory({ userId, name: "Old" });
    await updateCategory(userId, category.id, { name: "Renamed" });
    const updated = await prisma.feedCategory.findUniqueOrThrow({
      where: { id: category.id },
    });
    expect(updated.name).toBe("Renamed");
  });

  it("nulls feeds' category on delete instead of deleting feeds", async () => {
    const category = await createCategory({ userId, name: "Tech" });
    const feed = await createFeed({ userId, feedCategoryId: category.id });

    await deleteCategory(userId, category.id);

    expect(
      await prisma.feedCategory.count({ where: { id: category.id } }),
    ).toBe(0);
    const stillThere = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(stillThere.feedCategoryId).toBeNull();
  });
});

describe("feedRepository.refreshCategoryFeeds", () => {
  it("queues only auto-refresh feeds in the given category", async () => {
    const category = await createCategory({ userId, name: "Tech" });
    const inCategoryEnabled = await createFeed({
      userId,
      autoRefresh: true,
      feedCategoryId: category.id,
      link: "https://example.com/cat-on.xml",
    });
    await createFeed({
      userId,
      autoRefresh: false,
      feedCategoryId: category.id,
      link: "https://example.com/cat-off.xml",
    });
    await createFeed({
      userId,
      autoRefresh: true,
      feedCategoryId: null,
      link: "https://example.com/no-cat.xml",
    });

    await refreshCategoryFeeds(userId, category.id);

    expect(await queuedRefreshes()).toEqual([inCategoryEnabled.id]);
  });
});

describe("feed keyword filters", () => {
  it("writes exactly the disinterests it is given, adding none of its own", async () => {
    // Mirrors the fetch stub in "feedRepository.createFeed" above: createFeed
    // fetches and parses the feed URL before it writes anything.
    //
    // DEFAULT_DISINTERESTS is no longer merged in by createFeed itself — the
    // feed form prefills them into the submitted values instead, so the
    // reader can remove one before the feed exists. This proves createFeed
    // no longer adds them back: a feed created with only one disinterest, and
    // none of the defaults, ends up with only that one.
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title></channel></rss>`;
    vi.mocked(guardedFetch).mockResolvedValueOnce(new Response(xml));

    await createFeedForReader(userId, {
      title: "",
      link: "https://example.com/seeded.xml",
      interests: [],
      disinterests: ["USB driver development"],
      autoRefresh: true,
    });

    const feed = await prisma.feed.findFirstOrThrow({
      where: { userId },
      include: { filters: true },
    });

    expect(
      feed.filters
        .filter((filter) => filter.kind === "DISINTEREST")
        .map((filter) => filter.text),
    ).toEqual(["USB driver development"]);
  });

  it("replaces the whole filter set on update", async () => {
    const userId = (await createUser()).id;
    const feed = await createFeed({ userId });
    await createFeedFilter({
      feedId: feed.id,
      kind: "INTEREST",
      text: "gone after update",
    });

    await updateFeed(userId, feed.id, {
      title: feed.title,
      link: feed.link,
      autoRefresh: feed.autoRefresh,
      interests: ["kernel"],
      disinterests: ["usb"],
    });

    const filters = await prisma.feedFilter.findMany({
      where: { feedId: feed.id },
      orderBy: { text: "asc" },
    });

    expect(filters.map((filter) => `${filter.kind}:${filter.text}`)).toEqual([
      "INTEREST:kernel",
      "DISINTEREST:usb",
    ]);
  });

  it("does not re-seed the defaults on update", async () => {
    const userId = (await createUser()).id;
    const feed = await createFeed({ userId });

    await updateFeed(userId, feed.id, {
      title: feed.title,
      link: feed.link,
      autoRefresh: feed.autoRefresh,
      interests: [],
      disinterests: [],
    });

    expect(await prisma.feedFilter.count({ where: { feedId: feed.id } })).toBe(
      0,
    );
  });
});

describe("feedRepository.addFeedFilter", () => {
  it("creates the row with the given feedId, kind, and text", async () => {
    const feed = await createFeed({ userId });

    await addFeedFilter(userId, feed.id, "INTEREST", "kernel");

    const filter = await prisma.feedFilter.findFirstOrThrow({
      where: { feedId: feed.id },
    });
    expect(filter.feedId).toBe(feed.id);
    expect(filter.kind).toBe("INTEREST");
    expect(filter.text).toBe("kernel");
  });

  it("is idempotent: adding the same filter twice leaves exactly one row", async () => {
    const feed = await createFeed({ userId });

    await addFeedFilter(userId, feed.id, "INTEREST", "kernel");
    await expect(
      addFeedFilter(userId, feed.id, "INTEREST", "kernel"),
    ).resolves.not.toThrow();

    expect(await prisma.feedFilter.count({ where: { feedId: feed.id } })).toBe(
      1,
    );
  });

  it("is idempotent case-insensitively: adding a different-cased spelling leaves the original row", async () => {
    const feed = await createFeed({ userId });

    await addFeedFilter(userId, feed.id, "INTEREST", "politics");
    await addFeedFilter(userId, feed.id, "INTEREST", "Politics");

    const filters = await prisma.feedFilter.findMany({
      where: { feedId: feed.id },
    });
    expect(filters).toHaveLength(1);
    expect(filters[0].text).toBe("politics");
  });

  it("treats INTEREST and DISINTEREST as distinct for the same text", async () => {
    const feed = await createFeed({ userId });

    await addFeedFilter(userId, feed.id, "INTEREST", "kernel");
    await addFeedFilter(userId, feed.id, "DISINTEREST", "kernel");

    const filters = await prisma.feedFilter.findMany({
      where: { feedId: feed.id },
    });
    expect(filters.map((filter) => filter.kind).sort()).toEqual([
      "DISINTEREST",
      "INTEREST",
    ]);
  });
});

describe("feedRepository.removeFeedFilter", () => {
  it("deletes the matching row", async () => {
    const feed = await createFeed({ userId });
    await createFeedFilter({
      feedId: feed.id,
      kind: "INTEREST",
      text: "kernel",
    });

    await removeFeedFilter(userId, feed.id, "INTEREST", "kernel");

    expect(await prisma.feedFilter.count({ where: { feedId: feed.id } })).toBe(
      0,
    );
  });

  it("is a no-op when nothing matches", async () => {
    const feed = await createFeed({ userId });

    await expect(
      removeFeedFilter(userId, feed.id, "INTEREST", "does-not-exist"),
    ).resolves.not.toThrow();

    expect(await prisma.feedFilter.count({ where: { feedId: feed.id } })).toBe(
      0,
    );
  });

  it("removes only the matching kind, leaving the other kind intact", async () => {
    const feed = await createFeed({ userId });
    await createFeedFilter({
      feedId: feed.id,
      kind: "INTEREST",
      text: "kernel",
    });
    await createFeedFilter({
      feedId: feed.id,
      kind: "DISINTEREST",
      text: "kernel",
    });

    await removeFeedFilter(userId, feed.id, "DISINTEREST", "kernel");

    const filters = await prisma.feedFilter.findMany({
      where: { feedId: feed.id },
    });
    expect(filters.map((filter) => filter.kind)).toEqual(["INTEREST"]);
  });
});

describe("feedRepository keyword changes", () => {
  it("refresh no list, whether a keyword is added or removed", async () => {
    const feed = await createFeed({ userId });

    await addFeedFilter(userId, feed.id, "DISINTEREST", "kernel");
    await removeFeedFilter(userId, feed.id, "DISINTEREST", "kernel");

    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("feedRepository ownership", () => {
  const feedInput = (feedCategoryId?: number) => ({
    title: "Title",
    link: "https://example.com/feed.xml",
    interests: [],
    disinterests: [],
    autoRefresh: false,
    feedCategoryId,
  });

  it("updateCategory refuses a category that belongs to someone else", async () => {
    const other = await createUser();
    const theirs = await createCategory({ userId: other.id, name: "Theirs" });

    await expect(
      updateCategory(userId, theirs.id, { name: "Hijacked" }),
    ).rejects.toThrow();

    const untouched = await prisma.feedCategory.findUniqueOrThrow({
      where: { id: theirs.id },
    });
    expect(untouched.name).toBe("Theirs");
  });

  it("deleteCategory refuses a category that belongs to someone else", async () => {
    const other = await createUser();
    const theirs = await createCategory({ userId: other.id });
    const theirFeed = await createFeed({
      userId: other.id,
      feedCategoryId: theirs.id,
    });

    await expect(deleteCategory(userId, theirs.id)).rejects.toThrow();

    expect(await prisma.feedCategory.count({ where: { id: theirs.id } })).toBe(
      1,
    );
    const feed = await prisma.feed.findUniqueOrThrow({
      where: { id: theirFeed.id },
    });
    expect(feed.feedCategoryId).toBe(theirs.id);
  });

  it("updateFeed refuses to file a feed under someone else's category", async () => {
    const other = await createUser();
    const theirs = await createCategory({ userId: other.id });
    const feed = await createFeed({ userId });

    await expect(
      updateFeed(userId, feed.id, feedInput(theirs.id)),
    ).rejects.toThrow("Category not found");

    const untouched = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(untouched.feedCategoryId).toBeNull();
  });

  it("updateFeed refuses a feed that belongs to someone else", async () => {
    const other = await createUser();
    const theirFeed = await createFeed({ userId: other.id, title: "Theirs" });

    await expect(updateFeed(userId, theirFeed.id, feedInput())).rejects.toThrow(
      "Feed not found",
    );

    const untouched = await prisma.feed.findUniqueOrThrow({
      where: { id: theirFeed.id },
    });
    expect(untouched.title).toBe("Theirs");
  });

  it("createFeed refuses to file a feed under someone else's category", async () => {
    const other = await createUser();
    const theirs = await createCategory({ userId: other.id });

    await expect(
      createFeedForReader(userId, feedInput(theirs.id)),
    ).rejects.toThrow("Category not found");

    expect(await prisma.feed.count({ where: { userId } })).toBe(0);
    expect(guardedFetch).not.toHaveBeenCalled();
  });

  it("getFeedFilters refuses a feed that belongs to someone else", async () => {
    const other = await createUser();
    const theirFeed = await createFeed({ userId: other.id });
    await createFeedFilter({
      feedId: theirFeed.id,
      kind: "INTEREST",
      text: "secret",
    });

    await expect(getFeedFilters(userId, theirFeed.id)).rejects.toThrow(
      "Feed not found",
    );
  });

  it("addFeedFilter refuses a feed that belongs to someone else", async () => {
    const other = await createUser();
    const theirFeed = await createFeed({ userId: other.id });

    await expect(
      addFeedFilter(userId, theirFeed.id, "DISINTEREST", "sport"),
    ).rejects.toThrow("Feed not found");

    expect(
      await prisma.feedFilter.count({ where: { feedId: theirFeed.id } }),
    ).toBe(0);
  });

  it("removeFeedFilter refuses a feed that belongs to someone else", async () => {
    const other = await createUser();
    const theirFeed = await createFeed({ userId: other.id });
    await createFeedFilter({
      feedId: theirFeed.id,
      kind: "DISINTEREST",
      text: "sport",
    });

    await expect(
      removeFeedFilter(userId, theirFeed.id, "DISINTEREST", "sport"),
    ).rejects.toThrow("Feed not found");

    expect(
      await prisma.feedFilter.count({ where: { feedId: theirFeed.id } }),
    ).toBe(1);
  });
});
