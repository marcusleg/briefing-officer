import {
  changeArticleStatusForUser,
  getArticleForUser,
  searchArticlesForUser,
} from "@/lib/ai/chat/articleTools";
import { chatTools, type ChatToolName } from "@/lib/ai/chat/toolRegistry";
import {
  tool,
  type InferUITools,
  type Tool,
  type UIDataTypes,
  type UIMessage,
} from "ai";

/**
 * The chat's tools, bound to one user. The model can choose what to search for
 * and which articles to change, but never whose: the user id is closed over
 * here. Changes run only after the reader approves them (see the route's
 * toolApproval).
 */
export const createChatTools = (userId: string) =>
  ({
    searchArticles: tool({
      description: chatTools.searchArticles.description,
      inputSchema: chatTools.searchArticles.inputSchema,
      execute: (input) => searchArticlesForUser(userId, input),
    }),
    getArticle: tool({
      description: chatTools.getArticle.description,
      inputSchema: chatTools.getArticle.inputSchema,
      execute: ({ id }) => getArticleForUser(userId, id),
    }),
    setArticleStatus: tool({
      description: chatTools.setArticleStatus.description,
      inputSchema: chatTools.setArticleStatus.inputSchema,
      execute: (input) => changeArticleStatusForUser(userId, input),
    }),
  }) satisfies Record<ChatToolName, Tool>;

export type ChatTools = ReturnType<typeof createChatTools>;

export type ChatUIMessage = UIMessage<
  unknown,
  UIDataTypes,
  InferUITools<ChatTools>
>;
