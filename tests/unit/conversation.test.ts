import {
  citedArticles,
  historyForModel,
  messageText,
  newlyAppliedChanges,
  showsOnlyTextSummary,
  spokenTextSoFar,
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
  ...extra,
});

const applied = (toolCallId: string, output: object) =>
  statusChange(toolCallId, "output-available", { output });

const counts = (changed: number) => ({
  status: "DISMISSED",
  changed: Array.from({ length: changed }, (_, index) => ({
    id: index + 1,
    previousStatus: "UNREAD",
  })),
  alreadyInStatus: 0,
  notFound: 0,
});

describe("messageText", () => {
  it("joins the text parts like paragraphs and leaves out tool calls", () => {
    expect(
      messageText(
        answer("a1", [
          text("First."),
          statusChange("call-1", "output-available", { output: counts(1) }),
          text("Second."),
        ]),
      ),
    ).toBe("First.\n\nSecond.");
  });
});

describe("spokenTextSoFar", () => {
  const done = (value: string) => ({ ...text(value), state: "done" });
  const streaming = (value: string) => ({ ...text(value), state: "streaming" });

  it("ends the paragraph of a finished text part that announces a tool call", () => {
    expect(
      spokenTextSoFar(
        answer("a1", [
          done("Let me look."),
          statusChange("call-1", "input-available"),
        ]),
      ),
    ).toBe("Let me look.\n\n");
  });

  it("keeps the text that follows as the next paragraph", () => {
    expect(
      spokenTextSoFar(
        answer("a1", [
          done("Let me look."),
          statusChange("call-1", "output-available", { output: counts(1) }),
          streaming("Done"),
        ]),
      ),
    ).toBe("Let me look.\n\nDone");
  });

  it("leaves a text part still being written open", () => {
    expect(spokenTextSoFar(answer("a1", [streaming("Let me")]))).toBe("Let me");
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
        statusChange("call-3", "input-available"),
        statusChange("call-4", "output-error", { errorText: "boom" }),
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
  it("compacts earlier turns", () => {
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
        applied("call-1", counts(2)),
      ]),
      ask("u2"),
    ];

    const history = historyForModel(messages);

    expect(history[1].parts[0]).toMatchObject({ output: article });
    // An undo needs the previous statuses, so they stay.
    expect(history[1].parts[1]).toEqual(messages[1].parts[1]);
    expect(history[2]).toBe(messages[2]);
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
