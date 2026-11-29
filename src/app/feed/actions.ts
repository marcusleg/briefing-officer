"use server";

import { FeedFilterKind } from "@/generated/prisma/client";
import * as feeds from "@/lib/repository/feedRepository";
import { CategorySchema, FeedSchema } from "@/lib/repository/feedSchema";
import * as opml from "@/lib/repository/opmlRepository";
import { getFeedDashboard } from "@/lib/repository/statsRepository";
import { getUserId } from "@/lib/repository/userRepository";

/**
 * The server actions behind the feed pages. Each one only resolves the
 * signed-in reader and forwards to a data function that takes the reader's id,
 * so a browser can never act on another reader's data.
 */

/** Everything the feed dashboard shows for the signed-in reader's range. */
export const loadFeedDashboard = async (from: Date, to: Date) =>
  getFeedDashboard(await getUserId(), from, to);

export const createFeed = async (feed: FeedSchema) =>
  feeds.createFeed(await getUserId(), feed);

export const updateFeed = async (feedId: number, feed: FeedSchema) =>
  feeds.updateFeed(await getUserId(), feedId, feed);

export const deleteFeed = async (feedId: number) =>
  feeds.deleteFeed(await getUserId(), feedId);

export const refreshFeed = async (feedId: number) =>
  feeds.refreshFeed(await getUserId(), feedId);

export const refreshCategoryFeeds = async (categoryId: number) =>
  feeds.refreshCategoryFeeds(await getUserId(), categoryId);

export const refreshFeeds = async () => feeds.refreshFeeds(await getUserId());

export const getCategories = async () => feeds.getCategories(await getUserId());

export const createCategory = async (category: CategorySchema) =>
  feeds.createCategory(await getUserId(), category);

export const updateCategory = async (
  categoryId: number,
  category: CategorySchema,
) => feeds.updateCategory(await getUserId(), categoryId, category);

export const deleteCategory = async (categoryId: number) =>
  feeds.deleteCategory(await getUserId(), categoryId);

export const getFeedFilters = async (feedId: number) =>
  feeds.getFeedFilters(await getUserId(), feedId);

export const addFeedFilter = async (
  feedId: number,
  kind: FeedFilterKind,
  text: string,
) => feeds.addFeedFilter(await getUserId(), feedId, kind, text);

export const removeFeedFilter = async (
  feedId: number,
  kind: FeedFilterKind,
  text: string,
) => feeds.removeFeedFilter(await getUserId(), feedId, kind, text);

export const importOpml = async (formData: FormData) =>
  opml.importOpml(await getUserId(), formData);
