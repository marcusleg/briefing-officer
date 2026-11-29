import { articleIdFromPath } from "@/lib/ai/chat/articlePath";
import {
  CHAT_STATUS_TARGETS,
  chatToolApproval,
  chatTools,
  statusChangesInPrompt,
} from "@/lib/ai/chat/toolRegistry";
import { buildChatSystemPrompt } from "@/lib/ai/prompts";
import { describe, expect, it } from "vitest";

describe("chat tool registry", () => {
  it("has the reader approve status changes and nothing else", () => {
    expect(chatToolApproval).toEqual({ setArticleStatus: "user-approval" });
  });

  it("offers the model every status the card can word", () => {
    expect(chatTools.setArticleStatus.inputSchema.shape.status.options).toEqual(
      CHAT_STATUS_TARGETS,
    );
    expect(statusChangesInPrompt).toBe(
      "dismiss articles, mark them unread or save them for later",
    );
  });
});

describe("chat system prompt", () => {
  const prompt = buildChatSystemPrompt({ today: new Date("2026-05-01") });

  it("cites articles by a path the app recognizes", () => {
    const example = /\]\((\/feed\/[^)]+)\)/.exec(prompt)?.[1];

    expect(example).toBeDefined();
    expect(articleIdFromPath(example!)).toBe(2);
  });

  it("names only tools the registry declares", () => {
    const named = new Set(prompt.match(/\b(?:search|get|set)Article\w*/g));

    expect([...named].sort()).toEqual(Object.keys(chatTools).sort());
  });
});
