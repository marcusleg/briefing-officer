"use server";

import { ArticleStatus } from "@/generated/prisma/client";
import { READER_FILTER_REASON } from "@/lib/article";
import prisma from "@/lib/prismaClient";
import { getUserId } from "@/lib/repository/userRepository";
import {
  changeOneArticleStatus,
  dismissUnreadPublishedBefore,
  revertArticleStatus,
  type StatusChange,
} from "@/lib/triage";
import { revalidatePath } from "next/cache";

/**
 * Every export of this module is a server action a client can call with any
 * article id, so the id alone must never be enough. The status actions resolve
 * the signed-in reader and hand the change to `@/lib/triage`, which owns every
 * rule about it; an article that is not the reader's fails just like a missing
 * one. Each returns the status the article held before, which is what its
 * undo hands to `restoreArticleStatus`.
 */
const changeStatus = async (articleId: number, change: StatusChange) =>
  changeOneArticleStatus(await getUserId(), articleId, change);

/**
 * Every list a status change can affect lives under `/feed`: the feeds and
 * categories, Read Later, Filtered, History and the navigation counts.
 */
const revalidateArticleLists = () => revalidatePath("/feed", "layout");

/** Scoped to the reader like the status actions; leaves `statusChangedAt` be. */
const setArticleArchived = async (articleId: number, archived: boolean) =>
  prisma.article.update({
    where: { id: articleId, userId: await getUserId() },
    data: { archived },
  });

export const dismissArticle = async (articleId: number) => {
  const previousStatus = await changeStatus(articleId, {
    status: "DISMISSED",
  });
  revalidateArticleLists();
  return previousStatus;
};

export const markArticleAsReadLater = async (articleId: number) => {
  const previousStatus = await changeStatus(articleId, {
    status: "READ_LATER",
  });
  revalidateArticleLists();
  return previousStatus;
};

/** Restore to the inbox, and take an article out of Read Later. */
export const markArticleAsUnread = async (articleId: number) => {
  const previousStatus = await changeStatus(articleId, { status: "UNREAD" });
  revalidateArticleLists();
  return previousStatus;
};

// Deliberately does not revalidate. Its only caller (NotInterestedButton)
// keeps a popover open over the article this just dismissed, so that the
// reader can teach the feed's filter; revalidating here would refresh the
// inbox list out from under it — the article drops out of the UNREAD query,
// its ArticleCard unmounts, and the popover vanishes before the reader can
// use it. The caller revalidates itself once the popover closes instead.
export const markArticleAsNotInteresting = async (articleId: number) =>
  changeStatus(articleId, {
    status: "FILTERED",
    filterReason: READER_FILTER_REASON,
  });

/** Undo: takes the status one of the actions above returned. */
export const restoreArticleStatus = async (
  articleId: number,
  previousStatus: ArticleStatus,
) => {
  await revertArticleStatus(await getUserId(), articleId, previousStatus);
  revalidateArticleLists();
};

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};

export const dismissArticlesOlderThanXDays = async (
  feedId: number,
  days: number,
) => {
  const count = await dismissUnreadPublishedBefore(
    await getUserId(),
    { feedId },
    daysAgo(days),
  );
  revalidateArticleLists();
  return count;
};

export const dismissCategoryArticlesOlderThanXDays = async (
  categoryId: number,
  days: number,
) => {
  const count = await dismissUnreadPublishedBefore(
    await getUserId(),
    { categoryId },
    daysAgo(days),
  );
  revalidateArticleLists();
  return count;
};

export const archiveArticle = async (articleId: number) => {
  const updatedArticle = await setArticleArchived(articleId, true);

  revalidatePath(`/feed/${updatedArticle.feedId}`);
  revalidatePath("/feed/archived");
  revalidatePath("/feed");
};

export const unarchiveArticle = async (articleId: number) => {
  const updatedArticle = await setArticleArchived(articleId, false);

  revalidatePath(`/feed/${updatedArticle.feedId}`);
  revalidatePath("/feed/archived");
  revalidatePath("/feed");
};
