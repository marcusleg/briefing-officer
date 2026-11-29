"use server";

import {
  getArticleSources,
  getArticlesForStatusChange,
} from "@/lib/repository/chatRepository";
import { getUserId } from "@/lib/repository/userRepository";

/**
 * The server actions behind the chat. Each one only resolves the signed-in
 * reader and forwards to a data function that takes the reader's id.
 */

/** The signed-in reader's articles a proposed status change would touch. */
export const loadArticlesForStatusChange = async (ids: number[]) =>
  getArticlesForStatusChange(await getUserId(), ids);

/** Source URLs of the signed-in reader's articles a chat answer cites. */
export const loadArticleSources = async (ids: number[]) =>
  getArticleSources(await getUserId(), ids);
