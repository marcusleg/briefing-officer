"use server";

import { ArticleStatus } from "@/generated/prisma/client";
import { READER_FILTER_REASON } from "@/lib/article";
import {
  setArticleStarred,
  type ArticleScope,
} from "@/lib/repository/articleRepository";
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
 * Every list a status change or a star can affect lives under `/feed`: the
 * feeds and categories, Read Later, Starred, Filtered, History, Search and
 * the navigation counts.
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

/**
 * Revalidates nothing: `useNotInterested` in `@/components/article/triage` says
 * when the lists refresh.
 */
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
  scope: ArticleScope,
  days: number,
) => {
  const count = await dismissUnreadPublishedBefore(
    await getUserId(),
    scope,
    daysAgo(days),
  );
  revalidateArticleLists();
  return count;
};

export const starArticle = async (articleId: number) => {
  await setArticleStarred(await getUserId(), articleId, true);
  revalidateArticleLists();
};

export const unstarArticle = async (articleId: number) => {
  await setArticleStarred(await getUserId(), articleId, false);
  revalidateArticleLists();
};
