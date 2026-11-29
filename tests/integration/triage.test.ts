import prisma from "@/lib/prismaClient";
import {
  applyFilterVerdict,
  changeArticleStatus,
  changeOneArticleStatus,
  dismissUnreadPublishedBefore,
  revertArticleStatus,
  type StatusChange,
} from "@/lib/triage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  createCategory,
  createFeed,
  createUser,
} from "../helpers/factories";

const longAgo = new Date("2020-01-01T00:00:00Z");

let userId: string;
let feedId: number;

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(async () => {
  userId = (await createUser()).id;
  feedId = (await createFeed({ userId })).id;
});

const reload = (id: number) =>
  prisma.article.findUniqueOrThrow({ where: { id } });

/** Runs `write` right after the module reads the articles' statuses. */
const interleave = (write: () => Promise<unknown>) => {
  const findMany = prisma.article.findMany.bind(prisma.article);
  vi.spyOn(prisma.article, "findMany").mockImplementationOnce(((
    args: Parameters<typeof findMany>[0],
  ) =>
    findMany(args).then(async (rows) => {
      await write();
      return rows;
    })) as typeof prisma.article.findMany);
};

describe("changeArticleStatus", () => {
  it("changes one article and stamps the time of the change", async () => {
    const article = await createArticle({
      userId,
      feedId,
      statusChangedAt: longAgo,
    });

    const outcome = await changeArticleStatus(userId, [article.id], {
      status: "DISMISSED",
    });

    expect(outcome).toEqual({
      changed: [{ id: article.id, previousStatus: "UNREAD" }],
      alreadyInStatus: [],
      notFound: [],
    });
    const updated = await reload(article.id);
    expect(updated.status).toBe("DISMISSED");
    expect(updated.statusChangedAt.getTime()).toBeGreaterThan(
      longAgo.getTime(),
    );
  });

  it("reports the status each changed article held before", async () => {
    const unread = await createArticle({ userId, feedId });
    const readLater = await createArticle({
      userId,
      feedId,
      status: "READ_LATER",
    });
    const filtered = await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      filterReason: "Off topic.",
    });

    const outcome = await changeArticleStatus(
      userId,
      [unread.id, readLater.id, filtered.id],
      { status: "DISMISSED" },
    );

    expect(outcome.changed).toEqual([
      { id: unread.id, previousStatus: "UNREAD" },
      { id: readLater.id, previousStatus: "READ_LATER" },
      { id: filtered.id, previousStatus: "FILTERED" },
    ]);
    for (const { id } of outcome.changed) {
      expect((await reload(id)).status).toBe("DISMISSED");
    }
  });

  it("leaves articles already in the target status untouched", async () => {
    const dismissed = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: longAgo,
    });
    const unread = await createArticle({ userId, feedId });

    const outcome = await changeArticleStatus(
      userId,
      [dismissed.id, unread.id],
      { status: "DISMISSED" },
    );

    expect(outcome).toEqual({
      changed: [{ id: unread.id, previousStatus: "UNREAD" }],
      alreadyInStatus: [dismissed.id],
      notFound: [],
    });
    // History keeps the moment it was first dismissed.
    expect((await reload(dismissed.id)).statusChangedAt).toEqual(longAgo);
  });

  it("counts another reader's article as not found and leaves it alone", async () => {
    const otherUserId = (await createUser()).id;
    const otherFeedId = (await createFeed({ userId: otherUserId })).id;
    const foreign = await createArticle({
      userId: otherUserId,
      feedId: otherFeedId,
      statusChangedAt: longAgo,
    });

    const outcome = await changeArticleStatus(userId, [foreign.id], {
      status: "DISMISSED",
    });

    expect(outcome).toEqual({
      changed: [],
      alreadyInStatus: [],
      notFound: [foreign.id],
    });
    const untouched = await reload(foreign.id);
    expect(untouched.status).toBe("UNREAD");
    expect(untouched.statusChangedAt).toEqual(longAgo);
  });

  it("counts missing ids as not found and duplicates once", async () => {
    const article = await createArticle({ userId, feedId });

    const outcome = await changeArticleStatus(
      userId,
      [article.id, article.id, 999_999],
      { status: "READ_LATER" },
    );

    expect(outcome).toEqual({
      changed: [{ id: article.id, previousStatus: "UNREAD" }],
      alreadyInStatus: [],
      notFound: [999_999],
    });
  });

  it("sorts a mix of articles into changed, already in status and not found", async () => {
    const otherUserId = (await createUser()).id;
    const otherFeedId = (await createFeed({ userId: otherUserId })).id;
    const unread = await createArticle({ userId, feedId });
    const dismissed = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
    });
    const foreign = await createArticle({
      userId: otherUserId,
      feedId: otherFeedId,
    });

    const outcome = await changeArticleStatus(
      userId,
      [unread.id, dismissed.id, foreign.id, 999_999],
      { status: "DISMISSED" },
    );

    expect(outcome).toEqual({
      changed: [{ id: unread.id, previousStatus: "UNREAD" }],
      alreadyInStatus: [dismissed.id],
      notFound: [foreign.id, 999_999],
    });
  });

  describe("when another request changes an article at the same time", () => {
    const elsewhere = new Date("2021-01-01T00:00:00Z");

    it("keeps the other request's dismissal and reports the article as already dismissed", async () => {
      const article = await createArticle({
        userId,
        feedId,
        status: "READ_LATER",
      });
      interleave(() =>
        prisma.article.update({
          where: { id: article.id },
          data: { status: "DISMISSED", statusChangedAt: elsewhere },
        }),
      );

      const outcome = await changeArticleStatus(userId, [article.id], {
        status: "DISMISSED",
      });

      expect(outcome).toEqual({
        changed: [],
        alreadyInStatus: [article.id],
        notFound: [],
      });
      expect((await reload(article.id)).statusChangedAt).toEqual(elsewhere);
    });

    it("reports the status the article held right before this change", async () => {
      const article = await createArticle({ userId, feedId });
      interleave(() =>
        prisma.article.update({
          where: { id: article.id },
          data: { status: "READ_LATER", statusChangedAt: elsewhere },
        }),
      );

      const outcome = await changeArticleStatus(userId, [article.id], {
        status: "DISMISSED",
      });

      expect(outcome.changed).toEqual([
        { id: article.id, previousStatus: "READ_LATER" },
      ]);
      expect((await reload(article.id)).status).toBe("DISMISSED");
    });

    it("counts an article deleted in between as not found", async () => {
      const article = await createArticle({ userId, feedId });
      interleave(() => prisma.article.delete({ where: { id: article.id } }));

      const outcome = await changeArticleStatus(userId, [article.id], {
        status: "DISMISSED",
      });

      expect(outcome).toEqual({
        changed: [],
        alreadyInStatus: [],
        notFound: [article.id],
      });
    });
  });

  it("does nothing for no ids", async () => {
    expect(await changeArticleStatus(userId, [], { status: "UNREAD" })).toEqual(
      { changed: [], alreadyInStatus: [], notFound: [] },
    );
  });

  describe("filter reason", () => {
    it("writes the reason when filtering", async () => {
      const article = await createArticle({ userId, feedId });

      await changeArticleStatus(userId, [article.id], {
        status: "FILTERED",
        filterReason: "Not about markets.",
      });

      const updated = await reload(article.id);
      expect(updated.status).toBe("FILTERED");
      expect(updated.filterReason).toBe("Not about markets.");
    });

    it("stores the reason without surrounding whitespace", async () => {
      const article = await createArticle({ userId, feedId });

      await changeArticleStatus(userId, [article.id], {
        status: "FILTERED",
        filterReason: "  Not about markets.\n",
      });

      expect((await reload(article.id)).filterReason).toBe(
        "Not about markets.",
      );
    });

    it.each(["", "   ", undefined])(
      "refuses to filter without a reason (%j)",
      async (filterReason) => {
        const article = await createArticle({ userId, feedId });

        await expect(
          changeArticleStatus(userId, [article.id], {
            status: "FILTERED",
            filterReason,
          } as StatusChange),
        ).rejects.toThrow("Filtering an article needs a reason.");
        expect((await reload(article.id)).status).toBe("UNREAD");
      },
    );

    it("keeps the reason of an article that is already filtered", async () => {
      const article = await createArticle({
        userId,
        feedId,
        status: "FILTERED",
        filterReason: "Off topic.",
      });

      await changeArticleStatus(userId, [article.id], {
        status: "FILTERED",
        filterReason: "Something else.",
      });

      expect((await reload(article.id)).filterReason).toBe("Off topic.");
    });

    it.each(["UNREAD", "READ_LATER", "DISMISSED"] as const)(
      "writes no reason when setting %s",
      async (status) => {
        const article = await createArticle({
          userId,
          feedId,
          status: "FILTERED",
          filterReason: "Off topic.",
        });

        // A reason smuggled past the type is ignored.
        await changeArticleStatus(userId, [article.id], {
          status,
          filterReason: "Smuggled.",
        } as StatusChange);

        const updated = await reload(article.id);
        expect(updated.status).toBe(status);
        expect(updated.filterReason).toBe("Off topic.");
      },
    );
  });
});

describe("changeOneArticleStatus", () => {
  it("returns the status the article held before", async () => {
    const article = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
    });

    expect(
      await changeOneArticleStatus(userId, article.id, {
        status: "READ_LATER",
      }),
    ).toBe("DISMISSED");
    expect((await reload(article.id)).status).toBe("READ_LATER");
  });

  it("returns the target status, and keeps the time, when already there", async () => {
    const article = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: longAgo,
    });

    expect(
      await changeOneArticleStatus(userId, article.id, { status: "DISMISSED" }),
    ).toBe("DISMISSED");
    expect((await reload(article.id)).statusChangedAt).toEqual(longAgo);
  });

  it("refuses another reader's article and leaves it alone", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
    });

    await expect(
      changeOneArticleStatus(userId, theirs.id, { status: "DISMISSED" }),
    ).rejects.toThrow();
    expect((await reload(theirs.id)).status).toBe("UNREAD");
  });
});

describe("revertArticleStatus", () => {
  it.each([
    ["DISMISSED", { status: "READ_LATER" }],
    ["READ_LATER", { status: "DISMISSED" }],
    ["UNREAD", { status: "FILTERED", filterReason: "Not for me." }],
    ["READ_LATER", { status: "UNREAD" }],
  ] as const)(
    "puts a %s article back after it was changed to %o",
    async (status, change) => {
      const article = await createArticle({ userId, feedId, status });

      const previous = await changeOneArticleStatus(userId, article.id, change);
      await revertArticleStatus(userId, article.id, previous);

      expect((await reload(article.id)).status).toBe(status);
    },
  );

  it("puts a restored article back into FILTERED with its reason", async () => {
    const article = await createArticle({
      userId,
      feedId,
      status: "FILTERED",
      filterReason: "Off topic.",
    });

    const previous = await changeOneArticleStatus(userId, article.id, {
      status: "UNREAD",
    });
    expect((await reload(article.id)).filterReason).toBe("Off topic.");
    await revertArticleStatus(userId, article.id, previous);

    const updated = await reload(article.id);
    expect(updated.status).toBe("FILTERED");
    expect(updated.filterReason).toBe("Off topic.");
  });

  it("leaves the time alone when undoing a change that changed nothing", async () => {
    const article = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
      statusChangedAt: longAgo,
    });

    const previous = await changeOneArticleStatus(userId, article.id, {
      status: "DISMISSED",
    });
    await revertArticleStatus(userId, article.id, previous);

    const updated = await reload(article.id);
    expect(updated.status).toBe("DISMISSED");
    expect(updated.statusChangedAt).toEqual(longAgo);
  });

  it("refuses another reader's article and leaves it alone", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
    });

    await expect(
      revertArticleStatus(userId, theirs.id, "DISMISSED"),
    ).rejects.toThrow();
    expect((await reload(theirs.id)).status).toBe("UNREAD");
  });
});

describe("applyFilterVerdict", () => {
  it("filters an unread article with the reason and stamps the time", async () => {
    const article = await createArticle({
      userId,
      feedId,
      statusChangedAt: longAgo,
    });

    expect(await applyFilterVerdict(userId, article.id, " Off topic. ")).toBe(
      true,
    );

    const updated = await reload(article.id);
    expect(updated.status).toBe("FILTERED");
    expect(updated.filterReason).toBe("Off topic.");
    expect(updated.statusChangedAt.getTime()).toBeGreaterThan(
      longAgo.getTime(),
    );
  });

  it.each(["READ_LATER", "DISMISSED", "FILTERED"] as const)(
    "leaves a %s article as the reader left it",
    async (status) => {
      const article = await createArticle({
        userId,
        feedId,
        status,
        statusChangedAt: longAgo,
        filterReason: status === "FILTERED" ? "Earlier." : null,
      });

      expect(await applyFilterVerdict(userId, article.id, "Off topic.")).toBe(
        false,
      );

      const updated = await reload(article.id);
      expect(updated.status).toBe(status);
      expect(updated.statusChangedAt).toEqual(longAgo);
      expect(updated.filterReason).toBe(
        status === "FILTERED" ? "Earlier." : null,
      );
    },
  );

  it("needs a reason", async () => {
    const article = await createArticle({ userId, feedId });

    await expect(applyFilterVerdict(userId, article.id, " ")).rejects.toThrow(
      "needs a reason",
    );
    expect((await reload(article.id)).status).toBe("UNREAD");
  });

  it("leaves another reader's article alone", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
    });

    expect(await applyFilterVerdict(userId, theirs.id, "Off topic.")).toBe(
      false,
    );
    expect((await reload(theirs.id)).status).toBe("UNREAD");
  });
});

describe("dismissUnreadPublishedBefore", () => {
  const cutoff = new Date("2026-01-01T00:00:00Z");
  const old = new Date("2025-06-01T00:00:00Z");
  const recent = new Date("2026-06-01T00:00:00Z");

  it("dismisses only the feed's unread articles published by the cutoff", async () => {
    const otherFeedId = (await createFeed({ userId })).id;
    const oldUnread = await createArticle({
      userId,
      feedId,
      publicationDate: old,
      statusChangedAt: longAgo,
    });
    const oldReadLater = await createArticle({
      userId,
      feedId,
      publicationDate: old,
      status: "READ_LATER",
    });
    const recentUnread = await createArticle({
      userId,
      feedId,
      publicationDate: recent,
    });
    const elsewhere = await createArticle({
      userId,
      feedId: otherFeedId,
      publicationDate: old,
    });

    expect(await dismissUnreadPublishedBefore(userId, { feedId }, cutoff)).toBe(
      1,
    );

    const dismissed = await reload(oldUnread.id);
    expect(dismissed.status).toBe("DISMISSED");
    expect(dismissed.statusChangedAt.getTime()).toBeGreaterThan(
      longAgo.getTime(),
    );
    expect((await reload(oldReadLater.id)).status).toBe("READ_LATER");
    expect((await reload(recentUnread.id)).status).toBe("UNREAD");
    expect((await reload(elsewhere.id)).status).toBe("UNREAD");
  });

  it("dismisses across the feeds of a category", async () => {
    const category = await createCategory({ userId });
    const inCategory = await createFeed({
      userId,
      feedCategoryId: category.id,
    });
    const article = await createArticle({
      userId,
      feedId: inCategory.id,
      publicationDate: old,
    });
    const outside = await createArticle({
      userId,
      feedId,
      publicationDate: old,
    });

    expect(
      await dismissUnreadPublishedBefore(
        userId,
        { categoryId: category.id },
        cutoff,
      ),
    ).toBe(1);
    expect((await reload(article.id)).status).toBe("DISMISSED");
    expect((await reload(outside.id)).status).toBe("UNREAD");
  });

  it("leaves another reader's articles alone", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
      publicationDate: old,
    });

    expect(
      await dismissUnreadPublishedBefore(
        userId,
        { feedId: otherFeed.id },
        cutoff,
      ),
    ).toBe(0);
    expect((await reload(theirs.id)).status).toBe("UNREAD");
  });
});
