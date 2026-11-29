"use client";

import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtSearchResult,
  ChainOfThoughtSearchResults,
  ChainOfThoughtStep,
} from "@/components/ai-elements/chain-of-thought";
import {
  chatTools,
  isChatToolName,
  type ActivityToolName,
} from "@/lib/ai/chat/toolRegistry";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import { SearchIcon } from "lucide-react";
import { useState } from "react";

export type ChatToolPart = Extract<
  ChatUIMessage["parts"][number],
  { type: `tool-${ActivityToolName}` }
>;

const toolName = (part: ChatUIMessage["parts"][number]) =>
  part.type.startsWith("tool-") ? part.type.slice("tool-".length) : undefined;

/** Whether `part` calls a tool the chat shows as a line in its activity. */
export const isActivityPart = (
  part: ChatUIMessage["parts"][number],
): part is ChatToolPart => {
  const name = toolName(part);
  return (
    name !== undefined && isChatToolName(name) && "activity" in chatTools[name]
  );
};

/**
 * The activity wording of the tool `part` calls. The part and the wording
 * belong to the same tool, which the union of all tools' wordings cannot
 * express.
 */
const wordingFor = (part: ChatToolPart) =>
  chatTools[toolName(part) as ActivityToolName].activity as {
    running: (input: unknown) => string;
    done: (input: unknown, output: unknown) => string;
    failed: string;
    found?: (output: unknown) => string[];
  };

/** One line telling the reader what the assistant looked at. */
export const describeToolActivity = (part: ChatToolPart): string => {
  const wording = wordingFor(part);
  switch (part.state) {
    case "output-available":
      return wording.done(part.input, part.output);
    case "output-error":
      return wording.failed;
    default:
      return wording.running(part.input);
  }
};

const isFinished = (part: ChatToolPart) =>
  part.state === "output-available" || part.state === "output-error";

const foundTitles = (part: ChatToolPart): string[] =>
  part.state === "output-available"
    ? (wordingFor(part).found?.(part.output) ?? [])
    : [];

/**
 * The assistant's searches and reads for one answer, collapsed unless the
 * reader opens it. A turn often makes several quick calls; opening and closing
 * the steps for each one would flash, so only the header follows them.
 */
const ToolActivity = ({
  parts,
  answering = false,
}: {
  parts: ChatToolPart[];
  /** Whether the assistant is still working on this answer. */
  answering?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const latest = parts[parts.length - 1];

  return (
    <ChainOfThought open={open} onOpenChange={setOpen}>
      <ChainOfThoughtHeader>
        {answering && latest
          ? describeToolActivity(latest)
          : "Searched your articles"}
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent>
        {parts.map((part) => {
          const titles = foundTitles(part);
          return (
            <ChainOfThoughtStep
              key={part.toolCallId}
              icon={SearchIcon}
              label={describeToolActivity(part)}
              status={isFinished(part) ? "complete" : "active"}
            >
              {titles.length > 0 && (
                <ChainOfThoughtSearchResults>
                  {titles.map((title, index) => (
                    <ChainOfThoughtSearchResult key={index}>
                      {title}
                    </ChainOfThoughtSearchResult>
                  ))}
                </ChainOfThoughtSearchResults>
              )}
            </ChainOfThoughtStep>
          );
        })}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
};

export default ToolActivity;
