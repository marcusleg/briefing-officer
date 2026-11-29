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
 *   restored article keeps its old reason; the UI stops showing it.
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

/**
 * Each write is one statement guarded on the status the article was just read
 * with, so it only lands on articles nobody changed since. An article another
 * request changed in between is not written; it is read again and classified
 * anew, which keeps `previousStatus` exact and never moves the time of a change
 * someone else just made.
 */
export const changeArticleStatus = async (
  userId: string,
  articleIds: number[],
  change: StatusChange,
): Promise<TriageOutcome> => {
  const filterReason =
    change.status === "FILTERED"
      ? (change.filterReason as string | undefined)?.trim()
      : undefined;
  if (change.status === "FILTERED" && !filterReason) {
    throw new Error("Filtering an article needs a reason.");
  }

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
      const status = statusById.get(id);
      if (status === undefined) {
        outcome.notFound.push(id);
      } else if (status === change.status) {
        outcome.alreadyInStatus.push(id);
      } else {
        byPreviousStatus.set(status, [
          ...(byPreviousStatus.get(status) ?? []),
          id,
        ]);
      }
    }

    const statusChangedAt = new Date();
    const unchanged: number[] = [];
    for (const [previousStatus, ids] of byPreviousStatus) {
      const written = await prisma.article.updateManyAndReturn({
        where: { id: { in: ids }, userId, status: previousStatus },
        data: {
          status: change.status,
          statusChangedAt,
          ...(filterReason === undefined ? {} : { filterReason }),
        },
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
