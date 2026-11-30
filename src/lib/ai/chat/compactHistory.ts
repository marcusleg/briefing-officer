import { chatTools, isChatToolName } from "@/lib/ai/chat/toolRegistry";
import { getToolName, isToolUIPart, type UIMessage } from "ai";

/**
 * The whole conversation goes to the model on every question, so earlier
 * search results would be paid for again and again. Earlier turns keep only
 * what each tool's declaration says to keep of its output; of an article,
 * that is its reference. The answers still cite their paths, and the model
 * can reopen any article with getArticle.
 *
 * The chat UI compacts before sending, so long chats stay under the route's
 * size limit; the route compacts again for bodies sent by other clients. This
 * module therefore runs in the browser too and imports no server code.
 */

/** What earlier turns keep of an output of the tool named `toolName`. */
export const compactToolOutput = (
  toolName: string,
  output: unknown,
): unknown => {
  if (
    !isChatToolName(toolName) ||
    typeof output !== "object" ||
    output === null
  ) {
    return output;
  }
  const declaration = chatTools[toolName];
  // Outputs are not validated against the tool's types; each declaration's
  // compact checks the shape it reads.
  const compact = "compact" in declaration ? declaration.compact : undefined;
  return compact ? (compact as (output: unknown) => unknown)(output) : output;
};

/** Compacts tool outputs in every message before the last user message. */
export const compactEarlierTurns = <M extends UIMessage>(
  messages: M[],
): M[] => {
  const currentTurnStart = messages.findLastIndex(
    (message) => message.role === "user",
  );

  return messages.map((message, index) =>
    index >= currentTurnStart || message.role !== "assistant"
      ? message
      : // The compacted output no longer matches the tool's output type; it
        // only goes to convertToModelMessages, which treats it as JSON.
        ({
          ...message,
          parts: message.parts.map((part) =>
            isToolUIPart(part) && part.state === "output-available"
              ? {
                  ...part,
                  output: compactToolOutput(getToolName(part), part.output),
                }
              : part,
          ),
        } as M),
  );
};
