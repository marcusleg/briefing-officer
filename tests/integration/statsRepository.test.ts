import prisma from "@/lib/prismaClient";
import {
  getChartFeeds,
  getDismissedArticlesPerDay,
  getFeedDashboard,
  getFilteredArticlesPerDay,
  getNewArticlesPerDay,
  getNumberOfReadLaterArticles,
  getNumberOfUnreadArticles,
  getOldestUnreadPublicationDate,
  getTokenUsageHistory,
  getUnreadArticlesPerFeed,
} from "@/lib/repository/statsRepository";
import { feedKey } from "@/lib/repository/statsTransforms";
import { beforeEach, describe, expect, it } from "vitest";
import { createArticle, createFeed, createUser } from "../helpers/factories";

let userId: string;
let feedId: number;

beforeEach(async () => {
  const user = await createUser();
  userId = user.id;
  feedId = (await createFeed({ userId, title: "Feed A" })).id;
});

describe("statsRepository counts", () => {
  it("counts unread articles (not read, not read-later)", async () => {
    await createArticle({ userId, feedId });
    await createArticle({ userId, feedId, status: "DISMISSED" });
    await createArticle({ userId, feedId, status: "READ_LATER" });

    expect(await getNumberOfUnreadArticles(userId)).toBe(1);
  });

  it("counts read-later articles", async () => {
    await createArticle({ userId, feedId, status: "READ_LATER" });
    await createArticle({ userId, feedId });

    expect(await getNumberOfReadLaterArticles(userId)).toBe(1);
  });

  it("does not count read-later articles as unread per feed", async () => {
    await createArticle({ userId, feedId });
    await createArticle({ userId, feedId, status: "DISMISSED" });
    await createArticle({ userId, feedId, status: "READ_LATER" });

    const perFeed = await getUnreadArticlesPerFeed(userId);
    expect(perFeed).toEqual([{ feedId, feedTitle: "Feed A", unread: 1 }]);
  });

  it("counts new articles per feed by their publication date", async () => {
    const otherFeedId = (await createFeed({ userId, title: "Feed B" })).id;
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-10T06:00:00.000Z"),
    });
    await createArticle({
      userId,
      feedId: otherFeedId,
      publicationDate: new Date("2026-02-10T22:00:00.000Z"),
    });
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-12T06:00:00.000Z"),
    });

    const { rows, feedKeys, dailyAverage } = await getNewArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-12T00:00:00.000Z"),
    );

    expect(rows).toEqual([
      { date: "2026-02-10", [feedKey(feedId)]: 1, [feedKey(otherFeedId)]: 1 },
      { date: "2026-02-11" },
      { date: "2026-02-12", [feedKey(feedId)]: 1 },
    ]);
    expect(new Set(feedKeys)).toEqual(
      new Set([feedKey(feedId), feedKey(otherFeedId)]),
    );
    expect(dailyAverage).toBe(1);
  });

  it("leaves articles published outside the range out of the new-article counts", async () => {
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-09T23:59:59.000Z"),
    });
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-11T00:00:00.000Z"),
    });

    const { rows } = await getNewArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([{ date: "2026-02-10" }]);
  });

  it("counts new articles sitting exactly on the range bounds", async () => {
    // SQLite keeps these as text with a "+00:00" offset, so a hand-rolled
    // string comparison against a "...Z" bound would sort the midnight article
    // below it and drop it. Prisma normalizes both sides; this pins that.
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-10T00:00:00.000Z"),
    });
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-11T23:59:59.999Z"),
    });

    const { rows } = await getNewArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-11T00:00:00.000Z"),
    );

    expect(rows).toEqual([
      { date: "2026-02-10", [feedKey(feedId)]: 1 },
      { date: "2026-02-11", [feedKey(feedId)]: 1 },
    ]);
  });

  it("counts dismissed articles but not hand-rejected ones as dismissed that day", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: day,
    });

    const { rows } = await getDismissedArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([{ date: "2026-02-10", [feedKey(feedId)]: 1 }]);
  });

  it("splits the dismissed articles of a day across their feeds", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    const otherFeedId = (await createFeed({ userId, title: "Feed B" })).id;
    await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId: otherFeedId,
      status: "DISMISSED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId: otherFeedId,
      status: "DISMISSED",
      statusChangedAt: day,
    });

    const { rows, feedKeys, dailyAverage } = await getDismissedArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([
      { date: "2026-02-10", [feedKey(feedId)]: 1, [feedKey(otherFeedId)]: 2 },
    ]);
    expect(new Set(feedKeys)).toEqual(
      new Set([feedKey(feedId), feedKey(otherFeedId)]),
    );
    expect(dailyAverage).toBe(3);
  });

  it("does not count another user's dismissed articles", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    const otherUser = await createUser();
    const otherFeed = await createFeed({ userId: otherUser.id });
    await createArticle({
      userId: otherUser.id,
      feedId: otherFeed.id,
      status: "DISMISSED",
      statusChangedAt: day,
    });

    const { rows, feedKeys } = await getDismissedArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([{ date: "2026-02-10" }]);
    expect(feedKeys).toEqual([]);
  });

  it("counts every rejected article for the day", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: day,
    });

    const { rows, dailyAverage } = await getFilteredArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([{ date: "2026-02-10", [feedKey(feedId)]: 3 }]);
    expect(dailyAverage).toBe(3);
  });

  it("splits the rejected articles of a day across their feeds", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    const otherFeedId = (await createFeed({ userId, title: "Feed B" })).id;
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId: otherFeedId,
      status: "FILTERED",
      statusChangedAt: day,
    });

    const { rows, feedKeys } = await getFilteredArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([
      { date: "2026-02-10", [feedKey(feedId)]: 1, [feedKey(otherFeedId)]: 1 },
    ]);
    expect(new Set(feedKeys)).toEqual(
      new Set([feedKey(feedId), feedKey(otherFeedId)]),
    );
  });

  it("leaves unread and dismissed articles out of the rejected counts", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    await createArticle({ userId, feedId, statusChangedAt: day });
    await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: day,
    });
    await createArticle({
      userId,
      feedId,
      status: "READ_LATER",
      statusChangedAt: day,
    });

    const { rows, dailyAverage } = await getFilteredArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([{ date: "2026-02-10" }]);
    expect(dailyAverage).toBe(0);
  });

  it("averages the total across every day in the range", async () => {
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: new Date("2026-02-10T12:00:00.000Z"),
    });
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: new Date("2026-02-12T12:00:00.000Z"),
    });

    const { rows, dailyAverage } = await getFilteredArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-12T00:00:00.000Z"),
    );

    expect(rows).toEqual([
      { date: "2026-02-10", [feedKey(feedId)]: 1 },
      { date: "2026-02-11" },
      { date: "2026-02-12", [feedKey(feedId)]: 1 },
    ]);
    expect(dailyAverage).toBeCloseTo(2 / 3);
  });

  it("does not count another user's rejected articles", async () => {
    const day = new Date("2026-02-10T12:00:00.000Z");
    const otherUser = await createUser();
    const otherFeed = await createFeed({ userId: otherUser.id });
    await createArticle({
      userId: otherUser.id,
      feedId: otherFeed.id,
      status: "FILTERED",
      statusChangedAt: day,
    });

    const { rows } = await getFilteredArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([{ date: "2026-02-10" }]);
  });

  it("returns an empty chart when the range covers no days", async () => {
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-10T06:00:00.000Z"),
    });

    const invalid = new Date("not a date");
    const empty = { rows: [], feedKeys: [], dailyAverage: 0 };

    await expect(
      getNewArticlesPerDay(userId, invalid, invalid),
    ).resolves.toEqual(empty);
    await expect(
      getDismissedArticlesPerDay(userId, invalid, invalid),
    ).resolves.toEqual(empty);
    await expect(
      getFilteredArticlesPerDay(userId, invalid, invalid),
    ).resolves.toEqual(empty);
  });

  it("keeps two feeds sharing a title apart in the per-feed counts", async () => {
    const otherFeedId = (await createFeed({ userId, title: "Feed A" })).id;
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-10T06:00:00.000Z"),
    });
    await createArticle({
      userId,
      feedId: otherFeedId,
      publicationDate: new Date("2026-02-10T06:00:00.000Z"),
    });

    const { rows, feedKeys } = await getNewArticlesPerDay(
      userId,
      new Date("2026-02-10T00:00:00.000Z"),
      new Date("2026-02-10T00:00:00.000Z"),
    );

    expect(rows).toEqual([
      { date: "2026-02-10", [feedKey(feedId)]: 1, [feedKey(otherFeedId)]: 1 },
    ]);
    expect(feedKeys).toHaveLength(2);
  });

  it("keeps two feeds sharing a title apart in the unread breakdown", async () => {
    const otherFeedId = (await createFeed({ userId, title: "Feed A" })).id;
    await createArticle({ userId, feedId });
    await createArticle({ userId, feedId: otherFeedId });

    expect(await getUnreadArticlesPerFeed(userId)).toEqual([
      { feedId, feedTitle: "Feed A", unread: 1 },
      { feedId: otherFeedId, feedTitle: "Feed A", unread: 1 },
    ]);
  });

  it("lists the user's feeds for the charts in a stable order", async () => {
    const otherFeedId = (await createFeed({ userId, title: "Feed B" })).id;

    expect(await getChartFeeds(userId)).toEqual([
      { id: feedId, title: "Feed A" },
      { id: otherFeedId, title: "Feed B" },
    ]);
  });

  it("leaves another user's feeds out of the chart feed list", async () => {
    const otherUser = await createUser();
    await createFeed({ userId: otherUser.id, title: "Not Mine" });

    expect(await getChartFeeds(userId)).toEqual([
      { id: feedId, title: "Feed A" },
    ]);
  });

  it("reports token usage history by date and model", async () => {
    await prisma.tokenUsage.create({
      data: {
        userId,
        date: "2026-06-17",
        model: "test-model",
        inputTokens: 10,
        outputTokens: 5,
      },
    });

    await expect(
      getTokenUsageHistory(
        userId,
        new Date("2026-06-17T00:00:00.000Z"),
        new Date("2026-06-17T23:59:59.999Z"),
      ),
    ).resolves.toEqual({
      rows: [
        {
          date: "2026-06-17",
          "test-model_input": 10,
          "test-model_output": 5,
        },
      ],
      models: ["test-model"],
      dailyAverage: { input: 10, output: 5 },
    });
  });

  it("finds the publication date of the oldest unread article", async () => {
    const oldest = new Date("2026-02-10T06:00:00.000Z");
    await createArticle({ userId, feedId, publicationDate: oldest });
    await createArticle({
      userId,
      feedId,
      publicationDate: new Date("2026-02-12T06:00:00.000Z"),
    });

    expect(await getOldestUnreadPublicationDate(userId)).toEqual(oldest);
  });

  it("looks past read, read-later and other users' articles for the oldest unread one", async () => {
    const otherUser = await createUser();
    const otherFeedId = (await createFeed({ userId: otherUser.id })).id;
    const older = new Date("2026-02-01T06:00:00.000Z");
    await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      publicationDate: older,
    });
    await createArticle({
      userId,
      feedId,
      status: "READ_LATER",
      publicationDate: older,
    });
    await createArticle({
      userId: otherUser.id,
      feedId: otherFeedId,
      publicationDate: older,
    });
    const oldestUnread = new Date("2026-02-10T06:00:00.000Z");
    await createArticle({ userId, feedId, publicationDate: oldestUnread });

    expect(await getOldestUnreadPublicationDate(userId)).toEqual(oldestUnread);
  });

  it("has no oldest unread article when nothing is unread", async () => {
    await createArticle({ userId, feedId, status: "DISMISSED" });

    expect(await getOldestUnreadPublicationDate(userId)).toBeNull();
  });
});

describe("getFeedDashboard", () => {
  it("gathers the reader's statistics for the range in one result", async () => {
    const otherUser = await createUser();
    await createFeed({ userId: otherUser.id, title: "Not Mine" });
    const published = new Date("2026-02-10T06:00:00.000Z");
    await createArticle({ userId, feedId, publicationDate: published });
    await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: new Date("2026-02-10T12:00:00.000Z"),
    });
    await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      statusChangedAt: new Date("2026-02-10T12:00:00.000Z"),
    });
    await prisma.tokenUsage.create({
      data: {
        userId,
        date: "2026-02-10",
        model: "test-model",
        inputTokens: 10,
        outputTokens: 5,
      },
    });

    const from = new Date("2026-02-10T00:00:00.000Z");
    const to = new Date("2026-02-10T00:00:00.000Z");
    expect(await getFeedDashboard(userId, from, to)).toEqual({
      feeds: [{ id: feedId, title: "Feed A" }],
      unreadPerFeed: [{ feedId, feedTitle: "Feed A", unread: 1 }],
      oldestUnread: published,
      tokenUsage: {
        rows: [
          {
            date: "2026-02-10",
            "test-model_input": 10,
            "test-model_output": 5,
          },
        ],
        models: ["test-model"],
        dailyAverage: { input: 10, output: 5 },
      },
      newArticles: {
        rows: [{ date: "2026-02-10", [feedKey(feedId)]: 1 }],
        feedKeys: [feedKey(feedId)],
        dailyAverage: 1,
      },
      dismissedArticles: {
        rows: [{ date: "2026-02-10", [feedKey(feedId)]: 1 }],
        feedKeys: [feedKey(feedId)],
        dailyAverage: 1,
      },
      filteredArticles: {
        rows: [{ date: "2026-02-10", [feedKey(feedId)]: 1 }],
        feedKeys: [feedKey(feedId)],
        dailyAverage: 1,
      },
    });
  });
});
