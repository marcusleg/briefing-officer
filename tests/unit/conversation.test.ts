import { NOT_APPLIED_REASON } from "@/lib/ai/chat/compactHistory";
import {
  citedArticles,
  historyForModel,
  messageText,
  newlyAppliedChanges,
  pendingApprovalIds,
  showsOnlyTextSummary,
} from "@/lib/ai/chat/conversation";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import { describe, expect, it } from "vitest";

const ask = (id: string, text = "?") =>
  ({ id, role: "user", parts: [{ type: "text", text }] }) as ChatUIMessage;

const answer = (id: string, parts: unknown[]) =>
  ({ id, role: "assistant", parts }) as ChatUIMessage;

const text = (value: string) => ({ type: "text", text: value });

const statusChange = (
  toolCallId: string,
  state: string,
  extra: object = {},
) => ({
  type: "tool-setArticleStatus",
  toolCallId,
  state,
  input: { ids: [1], status: "DISMISSED" },
  approval: { id: `approval-${toolCallId}` },
  ...extra,
});

const applied = (toolCallId: string, output: object) =>
  statusChange(toolCallId, "output-available", {
    approval: { id: `approval-${toolCallId}`, approved: true },
    output,
  });

const counts = (changed: number) => ({
  status: "DISMISSED",
  changed,
  alreadyInStatus: 0,
  notFound: 0,
});

describe("messageText", () => {
  it("joins the text parts like paragraphs and leaves out tool calls", () => {
    expect(
      messageText(
        answer("a1", [
          text("First."),
          statusChange("call-1", "approval-requested"),
          text("Second."),
        ]),
      ),
    ).toBe("First.\n\nSecond.");
  });
});

describe("pendingApprovalIds", () => {
  it("lists every change the last answer is waiting on", () => {
    const messages = [
      ask("u1"),
      answer("a1", [
        text("Shall I?"),
        statusChange("call-1", "approval-requested"),
        statusChange("call-2", "approval-requested"),
      ]),
    ];

    expect(pendingApprovalIds(messages)).toEqual([
      "approval-call-1",
      "approval-call-2",
    ]);
  });

  it("leaves out changes already answered", () => {
    const messages = [
      ask("u1"),
      answer("a1", [
        statusChange("call-1", "approval-responded", {
          approval: { id: "approval-call-1", approved: true },
        }),
        statusChange("call-2", "approval-requested"),
      ]),
    ];

    expect(pendingApprovalIds(messages)).toEqual(["approval-call-2"]);
  });

  it("finds nothing waiting once the reader has written again", () => {
    const messages = [
      ask("u1"),
      answer("a1", [statusChange("call-1", "approval-requested")]),
      ask("u2"),
    ];

    expect(pendingApprovalIds(messages)).toEqual([]);
  });

  it("finds nothing waiting in an earlier answer", () => {
    const messages = [
      ask("u1"),
      answer("a1", [statusChange("call-1", "approval-requested")]),
      ask("u2"),
      answer("a2", [text("Done.")]),
    ];

    expect(pendingApprovalIds(messages)).toEqual([]);
  });

  it("finds nothing in an empty chat", () => {
    expect(pendingApprovalIds([])).toEqual([]);
  });
});

describe("newlyAppliedChanges", () => {
  it("lists changes that changed articles, across answers", () => {
    const messages = [
      ask("u1"),
      answer("a1", [applied("call-1", counts(1))]),
      ask("u2"),
      answer("a2", [applied("call-2", counts(3))]),
    ];

    expect(newlyAppliedChanges(messages, new Set())).toEqual([
      "call-1",
      "call-2",
    ]);
  });

  it("leaves out changes already seen", () => {
    const messages = [
      ask("u1"),
      answer("a1", [
        applied("call-1", counts(1)),
        applied("call-2", counts(1)),
      ]),
    ];

    expect(newlyAppliedChanges(messages, new Set(["call-1"]))).toEqual([
      "call-2",
    ]);
  });

  it("leaves out changes that changed nothing, failed or have not run", () => {
    const messages = [
      ask("u1"),
      answer("a1", [
        applied("call-1", counts(0)),
        applied("call-2", { error: "update failed" }),
        statusChange("call-3", "approval-requested"),
        statusChange("call-4", "approval-responded", {
          approval: { id: "approval-call-4", approved: true },
        }),
        statusChange("call-5", "output-denied", {
          approval: { id: "approval-call-5", approved: false },
        }),
      ]),
    ];

    expect(newlyAppliedChanges(messages, new Set())).toEqual([]);
  });
});

describe("citedArticles", () => {
  it("lists the articles the answers cite, each once", () => {
    const messages = [
      ask("u1"),
      answer("a1", [
        text("It beat ([report](/feed/1/article/2/text-summary))."),
        text("Meta fell ([Meta](/feed/3/article/4/text-summary))."),
      ]),
      ask("u2"),
      answer("a2", [
        text("Again ([report](/feed/1/article/2/text-summary))."),
        text("And ([more](/feed/1/article/5/text-summary))."),
      ]),
    ];

    expect(citedArticles(messages)).toEqual([2, 4, 5]);
  });

  it("ignores article paths the reader types", () => {
    const messages = [
      ask("u1", "What about /feed/1/article/9/text-summary?"),
      answer("a1", [text("No articles.")]),
    ];

    expect(citedArticles(messages)).toEqual([]);
  });
});

describe("historyForModel", () => {
  it("declines an approval that never ran and compacts earlier turns", () => {
    const article = {
      id: 2,
      title: "Alphabet beats",
      path: "/feed/1/article/2/text-summary",
    };
    const messages = [
      ask("u1"),
      answer("a1", [
        {
          type: "tool-getArticle",
          toolCallId: "call-0",
          state: "output-available",
          input: { id: 2 },
          output: { ...article, text: "x".repeat(5000), truncated: false },
        },
        statusChange("call-1", "approval-responded", {
          approval: { id: "approval-call-1", approved: true },
        }),
      ]),
      ask("u2"),
    ];

    const history = historyForModel(messages);

    expect(history[1].parts[0]).toMatchObject({ output: article });
    expect(history[1].parts[1]).toMatchObject({
      approval: {
        id: "approval-call-1",
        approved: false,
        reason: NOT_APPLIED_REASON,
      },
    });
    expect(history[2]).toBe(messages[2]);
  });

  it("keeps an approval in the last answer, which is about to run", () => {
    const messages = [
      ask("u1"),
      answer("a1", [
        statusChange("call-1", "approval-responded", {
          approval: { id: "approval-call-1", approved: true },
        }),
      ]),
    ];

    expect(historyForModel(messages)).toEqual(messages);
  });
});

describe("showsOnlyTextSummary", () => {
  it("holds until the reader asks their own first question", () => {
    const opening = [ask("u1"), answer("a1", [text(".")])];
    const asked = [...opening, ask("u2")];

    expect(showsOnlyTextSummary([])).toBe(true);
    expect(showsOnlyTextSummary(opening)).toBe(true);
    expect(showsOnlyTextSummary(asked)).toBe(false);
  });
});
