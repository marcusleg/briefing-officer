import type { ArticleStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";

/**
 * Triage: changing the status of one or many of a reader's articles.
 *
 * The rules live here so every caller gets them:
 *
 * - `status` and `statusChangedAt` are written together, so History can read
 *   `statusChangedAt` as the dismissal time of a DISMISSED article.
 * - An article already in the target status is left untouched, so that time
 *   stays the moment it first got there.
 * - FILTERED always comes with a reason, and no other status writes one. A
 *   restored article keeps its old reason; the UI stops showing it, and undoing
 *   the restore brings it back.
 * - The AI's filter verdict and the bulk dismissal of old articles only move
 *   UNREAD articles, so neither overrides what the reader already decided.
 * - Every change is scoped to the reader: another reader's article counts as
 *   not found, exactly like a missing one.
 *
 * Callers pass the id of the signed-in reader. This module must never be
 * imported by a `"use server"` module that exports these functions, or a
 * browser could pass any user id.
 */

export type StatusChange =
  | { status: "FILTERED"; filterReason: string }
  | { status: Exclude<ArticleStatus, "FILTERED"> };

export interface TriageOutcome {
  /** Articles whose status changed, with the status each held before. */
  changed: { id: number; previousStatus: ArticleStatus }[];
  /** Articles that already had the target status. */
  alreadyInStatus: number[];
  /** Ids that are missing or belong to another reader. */
  notFound: number[];
}

/** Rounds before giving up on articles that keep changing under us. */
const MAX_ATTEMPTS = 3;

const requireFilterReason = (filterReason: string | undefined) => {
  const trimmed = filterReason?.trim();
  if (!trimmed) {
    throw new Error("Filtering an article needs a reason.");
  }
  return trimmed;
};

/** `filterReason` is left as it is when undefined. */
const statusData = (status: ArticleStatus, filterReason?: string) => ({
  status,
  statusChangedAt: new Date(),
  ...(filterReason === undefined ? {} : { filterReason }),
});

/**
 * Each write is one statement guarded on the status the article was just read
 * with, so it only lands on articles nobody changed since. An article another
 * request changed in between is not written; it is read again and classified
 * anew, which keeps `previousStatus` exact and never moves the time of a change
 * someone else just made.
 */
const transition = async (
  userId: string,
  articleIds: number[],
  status: ArticleStatus,
  filterReason: string | undefined,
): Promise<TriageOutcome> => {
  const outcome: TriageOutcome = {
    changed: [],
    alreadyInStatus: [],
    notFound: [],
  };
  let pending = [...new Set(articleIds)];

  for (let attempt = 0; pending.length > 0; attempt++) {
    if (attempt === MAX_ATTEMPTS) {
      throw new Error("Articles kept changing while their status was set.");
    }

    const found = await prisma.article.findMany({
      where: { id: { in: pending }, userId },
      select: { id: true, status: true },
    });
    const statusById = new Map(found.map((a) => [a.id, a.status]));

    const byPreviousStatus = new Map<ArticleStatus, number[]>();
    for (const id of pending) {
      const current = statusById.get(id);
      if (current === undefined) {
        outcome.notFound.push(id);
      } else if (current === status) {
        outcome.alreadyInStatus.push(id);
      } else {
        byPreviousStatus.set(current, [
          ...(byPreviousStatus.get(current) ?? []),
          id,
        ]);
      }
    }

    const data = statusData(status, filterReason);
    const unchanged: number[] = [];
    for (const [previousStatus, ids] of byPreviousStatus) {
      const written = await prisma.article.updateManyAndReturn({
        where: { id: { in: ids }, userId, status: previousStatus },
        data,
        select: { id: true },
      });
      const writtenIds = new Set(written.map((a) => a.id));
      for (const id of ids) {
        if (writtenIds.has(id)) {
          outcome.changed.push({ id, previousStatus });
        } else {
          unchanged.push(id);
        }
      }
    }
    pending = unchanged;
  }

  return outcome;
};

/** Changes the status of many of a reader's articles and reports how each fared. */
export const changeArticleStatus = async (
  userId: string,
  articleIds: number[],
  change: StatusChange,
): Promise<TriageOutcome> =>
  transition(
    userId,
    articleIds,
    change.status,
    change.status === "FILTERED"
      ? requireFilterReason(change.filterReason)
      : undefined,
  );

const previousStatusOf = (
  articleId: number,
  status: ArticleStatus,
  outcome: TriageOutcome,
): ArticleStatus => {
  if (outcome.notFound.length > 0) {
    throw new Error(`Article ${articleId} not found.`);
  }
  return outcome.changed[0]?.previousStatus ?? status;
};

/**
 * Changes the status of one of a reader's articles and returns the status it
 * held before: the target status itself when it was already there. Handing
 * that back to `revertArticleStatus` undoes the change exactly. Throws when the
 * article is missing or another reader's.
 */
export const changeOneArticleStatus = async (
  userId: string,
  articleId: number,
  change: StatusChange,
): Promise<ArticleStatus> =>
  previousStatusOf(
    articleId,
    change.status,
    await changeArticleStatus(userId, [articleId], change),
  );

/**
 * Undo: puts an article back into the status `changeOneArticleStatus` reported
 * it held. Going back to FILTERED writes no reason: the article still holds the
 * one it was filtered with. Throws when the article is missing or another
 * reader's.
 */
export const revertArticleStatus = async (
  userId: string,
  articleId: number,
  previousStatus: ArticleStatus,
): Promise<void> => {
  previousStatusOf(
    articleId,
    previousStatus,
    await transition(userId, [articleId], previousStatus, undefined),
  );
};

/**
 * Files the AI's verdict that an article does not belong in the reader's
 * inbox. Only an UNREAD article is filtered: one the reader already saved,
 * dismissed or filtered keeps its status and its time. Returns whether the
 * article was filtered.
 */
export const applyFilterVerdict = async (
  userId: string,
  articleId: number,
  filterReason: string,
): Promise<boolean> => {
  const { count } = await prisma.article.updateMany({
    where: { id: articleId, userId, status: "UNREAD" },
    data: statusData("FILTERED", requireFilterReason(filterReason)),
  });
  return count > 0;
};

/**
 * Dismisses the reader's UNREAD articles in one feed or category published at
 * or before `publishedBefore`. Articles saved for later stay. Returns how many
 * were dismissed.
 */
export const dismissUnreadPublishedBefore = async (
  userId: string,
  scope: { feedId: number } | { categoryId: number },
  publishedBefore: Date,
): Promise<number> => {
  const { count } = await prisma.article.updateMany({
    where: {
      ...("feedId" in scope
        ? { feedId: scope.feedId }
        : { feed: { is: { feedCategoryId: scope.categoryId } } }),
      publicationDate: { lte: publishedBefore },
      status: "UNREAD",
      userId,
    },
    data: statusData("DISMISSED"),
  });
  return count;
};
