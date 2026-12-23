import prisma from "@/lib/prismaClient";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFeed, createUser } from "../helpers/factories";

vi.mock("@/lib/readFeed", () => ({ readFeed: vi.fn() }));

import { refreshFeedJob } from "@/lib/jobs/handlers/refreshFeedJob";
import { readFeed, type FeedItem } from "@/lib/readFeed";

let userId: string;

const feedItem = (title: string, link: string) => ({
  title,
  link,
  description: null,
  publicationDate: new Date(),
  commentsLink: null,
  author: null,
});

const servesItems = (items: FeedItem[]) =>
  vi.mocked(readFeed).mockResolvedValue({ title: "Feed", items });

beforeEach(async () => {
  userId = (await createUser()).id;
  servesItems([]);
});

describe("refreshFeedJob", () => {
  it("creates articles read from the feed and updates lastFetched", async () => {
    const feed = await createFeed({ userId });
    servesItems([
      feedItem("First", "https://example.com/1"),
      feedItem("Second", "https://example.com/2"),
    ]);

    const owner = await refreshFeedJob(feed.id);

    expect(owner).toBe(userId);
    expect(await prisma.article.count({ where: { feedId: feed.id } })).toBe(2);
    const refreshed = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(refreshed.lastFetched.getTime()).toBeGreaterThan(0);
  });

  it("enqueues one PROCESS_ARTICLE job per new article and none for known ones", async () => {
    const feed = await createFeed({ userId });
    servesItems([feedItem("First", "https://example.com/1")]);
    await refreshFeedJob(feed.id);
    await prisma.job.deleteMany();

    servesItems([
      feedItem("First", "https://example.com/1"),
      feedItem("Second", "https://example.com/2"),
    ]);
    await refreshFeedJob(feed.id);

    const jobs = await prisma.job.findMany();
    const second = await prisma.article.findFirstOrThrow({
      where: { link: "https://example.com/2" },
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      kind: "PROCESS_ARTICLE",
      targetId: second.id,
      status: "PENDING",
    });
  });

  it("updates commentsLink on an existing article", async () => {
    const feed = await createFeed({ userId });
    servesItems([feedItem("Article", "https://example.com/1")]);
    await refreshFeedJob(feed.id);

    servesItems([
      {
        ...feedItem("Article", "https://example.com/1"),
        commentsLink: "https://example.com/1#comments",
      },
    ]);
    await refreshFeedJob(feed.id);

    const article = await prisma.article.findFirstOrThrow({
      where: { feedId: feed.id },
    });
    expect(article.commentsLink).toBe("https://example.com/1#comments");
    expect(await prisma.article.count({ where: { feedId: feed.id } })).toBe(1);
  });

  it("returns null and does nothing for a feed that no longer exists", async () => {
    const owner = await refreshFeedJob(999_999);

    expect(owner).toBeNull();
    expect(vi.mocked(readFeed)).not.toHaveBeenCalled();
  });

  it("propagates a failure to read the feed and leaves lastFetched unchanged", async () => {
    const feed = await createFeed({ userId });
    vi.mocked(readFeed).mockRejectedValue(new Error("unreachable"));

    await expect(refreshFeedJob(feed.id)).rejects.toThrow("unreachable");

    const unchanged = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(unchanged.lastFetched.getTime()).toBe(0);
  });

  it("fails and leaves lastFetched unchanged when the link serves no feed", async () => {
    const feed = await createFeed({ userId });
    vi.mocked(readFeed).mockResolvedValue(null);

    await expect(refreshFeedJob(feed.id)).rejects.toThrow(
      "Unable to parse feed.",
    );

    const unchanged = await prisma.feed.findUniqueOrThrow({
      where: { id: feed.id },
    });
    expect(unchanged.lastFetched.getTime()).toBe(0);
  });

  it("reads the feed at its link", async () => {
    const feed = await createFeed({ userId });

    await refreshFeedJob(feed.id);

    expect(readFeed).toHaveBeenCalledWith(feed.link);
  });
});
