import { citedArticleIds } from "@/lib/ai/chat/articlePath";
import {
  compactEarlierTurns,
  declineStaleApprovals,
} from "@/lib/ai/chat/compactHistory";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import type { UIMessage } from "ai";

/**
 * What a chat's messages say about the conversation: which status changes
 * wait for the reader, which ran, which articles the answers cite and what
 * the model gets to see. The chat UI and the chat route both use it, so it
 * runs in the browser and imports no server code.
 */

/** The reason the model sees when the reader types instead of answering a card. */
export const DECLINED_BY_REPLY = "The reader replied instead of approving.";

/** An answer's text, its parts separated like paragraphs. */
export const messageText = (message: ChatUIMessage) =>
  message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n");

/**
 * The approval ids of the status changes still waiting in the last answer.
 * Changes in earlier answers can no longer run, so they are not waiting.
 */
export const pendingApprovalIds = (messages: ChatUIMessage[]): string[] => {
  const last = messages.at(-1);
  if (last?.role !== "assistant") {
    return [];
  }
  return last.parts.flatMap((part) =>
    part.type === "tool-setArticleStatus" && part.state === "approval-requested"
      ? [part.approval.id]
      : [],
  );
};

/**
 * The tool call ids of status changes that changed at least one article and
 * are not among `seen`.
 */
export const newlyAppliedChanges = (
  messages: ChatUIMessage[],
  seen: ReadonlySet<string>,
): string[] =>
  messages.flatMap((message) =>
    message.parts.flatMap((part) =>
      part.type === "tool-setArticleStatus" &&
      part.state === "output-available" &&
      !("error" in part.output) &&
      part.output.changed > 0 &&
      !seen.has(part.toolCallId)
        ? [part.toolCallId]
        : [],
    ),
  );

/** The ids of the articles the answers cite, each once, in order of citation. */
export const citedArticles = (messages: ChatUIMessage[]): number[] => [
  ...new Set(
    messages.flatMap((message) =>
      message.role === "assistant" ? citedArticleIds(messageText(message)) : [],
    ),
  ),
];

/**
 * The conversation as the model gets it. An approval that never ran becomes a
 * denial, and earlier turns keep only references to the articles they found.
 */
export const historyForModel = <M extends UIMessage>(messages: M[]): M[] =>
  compactEarlierTurns(declineStaleApprovals(messages));

/**
 * Whether a chat opened on an article still shows only its text summary,
 * which the reader reads from the top. Their own first question ends that.
 */
export const showsOnlyTextSummary = (messages: ChatUIMessage[]) =>
  messages.filter((message) => message.role === "user").length < 2;
