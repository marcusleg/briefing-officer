"use server";

import { ArticleStatus } from "@/generated/prisma/client";
import { READER_FILTER_REASON } from "@/lib/article";
import { setArticleArchived } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import {
  changeOneArticleStatus,
  dismissUnreadPublishedBefore,
  undoStatusChange,
  type StatusChange,
} from "@/lib/triage";
import { revalidatePath } from "next/cache";

/**
 * The server actions behind the article buttons. Each one only resolves the
 * signed-in reader and forwards to a data function that takes the reader's id,
 * so an article that is not the reader's fails just like a missing one. The
 * status actions hand the change to `@/lib/triage`, which owns every rule
 * about it, and return the status the article held before, which is what
 * their undo hands to `undoArticleStatusChange`.
 */
const changeStatus = async (articleId: number, change: StatusChange) =>
  changeOneArticleStatus(await getUserId(), articleId, change);

/**
 * Every list a status change can affect lives under `/feed`: the feeds and
 * categories, Read Later, Filtered, History and the navigation counts.
 */
const revalidateArticleLists = () => revalidatePath("/feed", "layout");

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

// Deliberately does not revalidate. Its only caller (useNotInterested)
// keeps the keyword suggestions open for the article this just filtered, so
// that the reader can teach the feed's filter; revalidating here would
// refresh the inbox list out from under them — the article drops out of the
// UNREAD query, its ArticleCard unmounts, and a popover on it vanishes before
// the reader can use it. The caller refreshes once the suggestions close
// instead.
export const markArticleAsNotInteresting = async (articleId: number) =>
  changeStatus(articleId, {
    status: "FILTERED",
    filterReason: READER_FILTER_REASON,
  });

/** Undo: takes the status one of the actions above returned. */
export const undoArticleStatusChange = async (
  articleId: number,
  previousStatus: ArticleStatus,
) => {
  await undoStatusChange(await getUserId(), articleId, previousStatus);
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
  const updatedArticle = await setArticleArchived(
    await getUserId(),
    articleId,
    true,
  );

  revalidatePath(`/feed/${updatedArticle.feedId}`);
  revalidatePath("/feed/archive");
  revalidatePath("/feed");
};

export const unarchiveArticle = async (articleId: number) => {
  const updatedArticle = await setArticleArchived(
    await getUserId(),
    articleId,
    false,
  );

  revalidatePath(`/feed/${updatedArticle.feedId}`);
  revalidatePath("/feed/archive");
  revalidatePath("/feed");
};
