"use client";

import { Message, MessageContent } from "@/components/ai-elements/message";
import StatusChangeCard from "@/components/chat/status-change-card";
import ToolActivity, { isActivityPart } from "@/components/chat/tool-activity";
import {
  SafeMarkdown,
  type NewTabHref,
} from "@/components/markdown/safe-markdown";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import type { ReactNode } from "react";

const ChatMessage = ({
  message,
  answering = false,
  actions,
  newTabHref,
}: {
  message: ChatUIMessage;
  /** Whether this answer is still being written. */
  answering?: boolean;
  /** Controls shown under the answer once it has been written. */
  actions?: ReactNode;
  /** What becomes of each link in the answer; see `NewTabHref`. */
  newTabHref?: NewTabHref;
}) => {
  if (message.role === "user") {
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n");

    return (
      <Message from="user">
        <MessageContent className="whitespace-pre-wrap">{text}</MessageContent>
      </Message>
    );
  }

  const toolParts = message.parts.filter(isActivityPart);

  return (
    <Message from="assistant">
      <MessageContent className="w-full">
        {toolParts.length > 0 && (
          <ToolActivity parts={toolParts} answering={answering} />
        )}
        {message.parts.map((part, index) => {
          if (part.type === "text") {
            return (
              <SafeMarkdown
                key={index}
                className="text-prose"
                newTabHref={newTabHref}
              >
                {part.text}
              </SafeMarkdown>
            );
          }
          if (part.type === "tool-setArticleStatus") {
            return (
              <StatusChangeCard
                key={part.toolCallId}
                part={part}
                answering={answering}
              />
            );
          }
          return null;
        })}
      </MessageContent>
      {!answering && actions}
    </Message>
  );
};

export default ChatMessage;
