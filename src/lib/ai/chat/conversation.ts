import { citedArticleIds } from "@/lib/ai/chat/articlePath";
import { compactEarlierTurns } from "@/lib/ai/chat/compactHistory";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import type { UIMessage } from "ai";

/**
 * What a chat's messages say about the conversation: which status changes
 * ran, which articles the answers cite, what of an answer is read aloud and
 * what the model gets to see. The chat UI and the chat route both use it, so
 * it runs in the browser and imports no server code.
 */

/** An answer's text, its parts separated like paragraphs. */
export const messageText = (message: ChatUIMessage) =>
  message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n");

/**
 * The text of an answer that may still be written, to read aloud. A text part
 * the model has finished, such as one announcing a tool call, ends its
 * paragraph even though more text may follow, so its last sentence is read
 * while the tool runs instead of when the next part starts.
 */
export const spokenTextSoFar = (message: ChatUIMessage) => {
  const text = messageText(message);
  const last = message.parts.findLast((part) => part.type === "text");
  return last?.state === "done" ? `${text}\n\n` : text;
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
      part.output.changed.length > 0 &&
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
 * The conversation as the model gets it: earlier turns keep only references
 * to the articles they found.
 */
export const historyForModel = <M extends UIMessage>(messages: M[]): M[] =>
  compactEarlierTurns(messages);

/**
 * Whether a chat opened on an article still shows only its text summary,
 * which the reader reads from the top. Their own first question ends that.
 */
export const showsOnlyTextSummary = (messages: ChatUIMessage[]) =>
  messages.filter((message) => message.role === "user").length < 2;
