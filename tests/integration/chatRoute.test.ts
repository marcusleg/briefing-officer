import prisma from "@/lib/prismaClient";
import { indexArticle } from "@/lib/search/articleIndexing";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  createCategory,
  createFeed,
  createUser,
} from "../helpers/factories";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
// The configured AI_REASONING_EFFORT, which a test may change.
const configured = vi.hoisted(() => ({
  effort: "provider-default" as ReasoningEffort,
}));
vi.mock("@/lib/ai/reasoningEffort", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/reasoningEffort")>()),
  get reasoningEffort() {
    return configured.effort;
  },
}));

import { POST } from "@/app/api/chat/route";
import type { ReasoningEffort } from "@/lib/ai/reasoningEffort";
import { substituteLanguageModel } from "@/lib/ai/writer";
import { auth } from "@/lib/auth";

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const streamOf = (chunks: LanguageModelV4StreamPart[]) => ({
  stream: simulateReadableStream({ chunks }),
});

const chatRequest = (body: unknown) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const question = (text: string) => ({
  id: "chat-1",
  trigger: "submit-message",
  messages: [{ id: "m1", role: "user", parts: [{ type: "text", text }] }],
});

let userId: string;
/** The default model; a request rejected before writing never calls it. */
let untouchedModel: MockLanguageModelV4;

beforeEach(async () => {
  userId = (await createUser()).id;
  untouchedModel = new MockLanguageModelV4();
  substituteLanguageModel(untouchedModel);
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);
});

afterEach(() => {
  substituteLanguageModel(undefined);
  vi.unstubAllEnvs();
  configured.effort = "provider-default";
});

describe("POST /api/chat", () => {
  it("returns 401 without a session and never calls the model", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null as never);

    const response = await POST(chatRequest(question("Hi")));

    expect(response.status).toBe(401);
    expect(untouchedModel.doStreamCalls).toHaveLength(0);
  });

  it("returns 400 for a malformed message list", async () => {
    const response = await POST(chatRequest({ messages: [{ nope: true }] }));

    expect(response.status).toBe(400);
  });

  it("returns 400 for a question with anything but text and never calls the model", async () => {
    const response = await POST(
      chatRequest({
        id: "chat-1",
        trigger: "submit-message",
        messages: [
          {
            id: "m1",
            role: "user",
            parts: [
              { type: "text", text: "What is in this file?" },
              {
                type: "file",
                mediaType: "application/pdf",
                url: "https://evil.example/secret.pdf",
              },
            ],
          },
        ],
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("Invalid chat request.");
    expect(untouchedModel.doStreamCalls).toHaveLength(0);
  });

  it("returns 413 for a body over 2 MB", async () => {
    const response = await POST(
      chatRequest(question("x".repeat(2 * 1024 * 1024 + 1))),
    );

    expect(response.status).toBe(413);
    expect(await response.text()).toBe("Chat request too large.");
    expect(untouchedModel.doStreamCalls).toHaveLength(0);
  });

  it("returns 413 when Content-Length announces more than 2 MB", async () => {
    const request = chatRequest(question("Hi"));
    const response = await POST(
      new Request(request, {
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(3 * 1024 * 1024),
        },
      }),
    );

    expect(response.status).toBe(413);
  });

  it("returns 503 when no AI provider is configured", async () => {
    substituteLanguageModel(undefined);
    for (const name of [
      "ANTHROPIC_API_KEY",
      "AZURE_OPENAI_API_KEY",
      "OPENAI_API_KEY",
    ]) {
      vi.stubEnv(name, "");
    }

    const response = await POST(chatRequest(question("Hi")));

    expect(response.status).toBe(503);
  });

  it("runs the search tool for the signed-in user, streams the answer and bills usage", async () => {
    const feedId = (await createFeed({ userId })).id;
    const own = await createArticle({
      userId,
      feedId,
      title: "Alphabet beats estimates",
    });
    await indexArticle(own.id);
    const otherUserId = (await createUser()).id;
    const otherFeedId = (await createFeed({ userId: otherUserId })).id;
    const foreign = await createArticle({
      userId: otherUserId,
      feedId: otherFeedId,
      title: "Alphabet secret memo",
    });
    await indexArticle(foreign.id);

    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: [
        streamOf([
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "searchArticles",
            input: JSON.stringify({ terms: ["Alphabet"] }),
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
          },
        ]),
        streamOf([
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "Answer" },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage,
          },
        ]),
      ],
    });
    substituteLanguageModel(model);

    const response = await POST(chatRequest(question("Alphabet news?")));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain("Answer");
    expect(model.doStreamCalls).toHaveLength(2);
    const secondPrompt = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(secondPrompt).toContain("Alphabet beats estimates");
    expect(secondPrompt).not.toContain("Alphabet secret memo");
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("Today is");

    await vi.waitFor(async () => {
      expect(await prisma.tokenUsage.findMany()).toEqual([
        expect.objectContaining({
          userId,
          model: "mock-model",
          inputTokens: 20,
          outputTokens: 10,
        }),
      ]);
    });
  });

  it("makes the last allowed step text-only so the reader always gets an answer", async () => {
    const toolCall = () =>
      streamOf([
        {
          type: "tool-call",
          toolCallId: "call-x",
          toolName: "searchArticles",
          input: JSON.stringify({ terms: ["Alphabet"] }),
        },
        {
          type: "finish",
          finishReason: { unified: "tool-calls", raw: undefined },
          usage,
        },
      ]);
    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: Array.from({ length: 10 }, toolCall),
    });
    substituteLanguageModel(model);

    const response = await POST(chatRequest(question("Alphabet news?")));
    await response.text();

    expect(model.doStreamCalls).toHaveLength(10);
    expect(model.doStreamCalls[8].toolChoice).not.toEqual({ type: "none" });
    expect(model.doStreamCalls[9].toolChoice).toEqual({ type: "none" });
  });

  it("still records the usage of completed steps when a later step fails", async () => {
    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: [
        streamOf([
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "searchArticles",
            input: JSON.stringify({ terms: ["Alphabet"] }),
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
          },
        ]),
        streamOf([{ type: "error", error: new Error("provider exploded") }]),
      ],
    });
    substituteLanguageModel(model);

    const response = await POST(chatRequest(question("Alphabet news?")));
    await response.text();

    await vi.waitFor(async () => {
      expect(await prisma.tokenUsage.findMany()).toEqual([
        expect.objectContaining({
          userId,
          inputTokens: 10,
          outputTokens: 5,
        }),
      ]);
    });
  });

  const statusCall = (ids: number[], status = "DISMISSED") =>
    streamOf([
      {
        type: "tool-call",
        toolCallId: "call-status",
        toolName: "setArticleStatus",
        input: JSON.stringify({ ids, status }),
      },
      {
        type: "finish",
        finishReason: { unified: "tool-calls", raw: undefined },
        usage,
      },
    ]);

  const textAnswer = (text: string) =>
    streamOf([
      { type: "text-start", id: "t1" },
      { type: "text-delta", id: "t1", delta: text },
      { type: "text-end", id: "t1" },
      {
        type: "finish",
        finishReason: { unified: "stop", raw: undefined },
        usage,
      },
    ]);

  it("changes the articles right away and lets the model confirm it", async () => {
    const feedId = (await createFeed({ userId })).id;
    const article = await createArticle({ userId, feedId });
    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: [statusCall([article.id]), textAnswer("Dismissed it.")],
    });
    substituteLanguageModel(model);

    const response = await POST(chatRequest(question("Dismiss it")));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).not.toContain("tool-approval-request");
    expect(body).toContain("Dismissed it.");
    const updated = await prisma.article.findUniqueOrThrow({
      where: { id: article.id },
    });
    expect(updated.status).toBe("DISMISSED");
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain(
      `{"id":${article.id},"previousStatus":"UNREAD"}`,
    );
  });

  it("never changes another user's article", async () => {
    const otherUserId = (await createUser()).id;
    const otherFeedId = (await createFeed({ userId: otherUserId })).id;
    const foreign = await createArticle({
      userId: otherUserId,
      feedId: otherFeedId,
    });
    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: [statusCall([foreign.id]), textAnswer("Not found.")],
    });
    substituteLanguageModel(model);

    const response = await POST(chatRequest(question("Dismiss it")));
    await response.text();

    const unchanged = await prisma.article.findUniqueOrThrow({
      where: { id: foreign.id },
    });
    expect(unchanged.status).toBe("UNREAD");
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain(
      '"notFound":1',
    );
  });

  it("undoes a change, putting each article back to its own previous status", async () => {
    const feedId = (await createFeed({ userId })).id;
    const wasUnread = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
    });
    const wasSaved = await createArticle({
      userId,
      feedId,
      status: "DISMISSED",
    });
    const model = new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: [
        streamOf([
          {
            type: "tool-call",
            toolCallId: "undo-unread",
            toolName: "setArticleStatus",
            input: JSON.stringify({ ids: [wasUnread.id], status: "UNREAD" }),
          },
          {
            type: "tool-call",
            toolCallId: "undo-saved",
            toolName: "setArticleStatus",
            input: JSON.stringify({
              ids: [wasSaved.id],
              status: "READ_LATER",
            }),
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
          },
        ]),
        textAnswer("Put them back."),
      ],
    });
    substituteLanguageModel(model);

    // The earlier change as the browser sends it back: an earlier turn, which
    // keeps the previous statuses its result records.
    const changed = [
      { id: wasUnread.id, previousStatus: "UNREAD" },
      { id: wasSaved.id, previousStatus: "READ_LATER" },
    ];
    const response = await POST(
      chatRequest({
        id: "chat-1",
        trigger: "submit-message",
        messages: [
          {
            id: "m1",
            role: "user",
            parts: [{ type: "text", text: "Dismiss them" }],
          },
          {
            id: "a1",
            role: "assistant",
            parts: [
              { type: "step-start" },
              {
                type: "tool-setArticleStatus",
                toolCallId: "call-status",
                state: "output-available",
                input: {
                  ids: [wasUnread.id, wasSaved.id],
                  status: "DISMISSED",
                },
                output: {
                  status: "DISMISSED",
                  changed,
                  alreadyInStatus: 0,
                  notFound: 0,
                },
              },
              { type: "text", text: "Dismissed 2 articles." },
            ],
          },
          {
            id: "m2",
            role: "user",
            parts: [{ type: "text", text: "Undo that" }],
          },
        ],
      }),
    );
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain("Put them back.");
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain(
      JSON.stringify(changed),
    );
    const restored = await prisma.article.findMany({
      where: { id: { in: [wasUnread.id, wasSaved.id] } },
      select: { id: true, status: true },
    });
    expect(restored).toEqual(
      expect.arrayContaining([
        { id: wasUnread.id, status: "UNREAD" },
        { id: wasSaved.id, status: "READ_LATER" },
      ]),
    );
  });
});

/** A model that answers one question in one sentence. */
const answer = () =>
  new MockLanguageModelV4({
    modelId: "mock-model",
    doStream: [
      streamOf([
        { type: "text-start", id: "t1" },
        { type: "text-delta", id: "t1", delta: "Alphabet grew." },
        { type: "text-end", id: "t1" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: undefined },
          usage,
        },
      ]),
    ],
  });

describe("POST /api/chat and the reader's feeds", () => {
  it("lists them in the instructions regardless of case, uncategorized last", async () => {
    const zoo = await createCategory({ userId, name: "Zoo" });
    const art = await createCategory({ userId, name: "art" });
    await createCategory({ userId, name: "Empty" });
    const gamma = await createFeed({
      userId,
      title: "Gamma",
      feedCategoryId: zoo.id,
    });
    const beta = await createFeed({
      userId,
      title: "beta",
      feedCategoryId: zoo.id,
    });
    const easel = await createFeed({
      userId,
      title: "Easel",
      feedCategoryId: art.id,
    });
    const loose = await createFeed({ userId, title: "Loose" });
    const model = answer();
    substituteLanguageModel(model);

    const response = await POST(chatRequest(question("Alphabet news?")));
    await response.text();

    const [instructions] = model.doStreamCalls[0].prompt;
    expect(instructions.content).toContain(
      [
        `- art (category ${art.id}): Easel (feed ${easel.id})`,
        `- Zoo (category ${zoo.id}): beta (feed ${beta.id}), Gamma (feed ${gamma.id})`,
        `- No category: Loose (feed ${loose.id})`,
        "</feeds>",
      ].join("\n"),
    );
  });
});

describe("POST /api/chat with the voice flag", () => {
  it("asks for an answer written to be heard", async () => {
    const model = answer();
    substituteLanguageModel(model);

    const response = await POST(
      chatRequest({ ...question("Alphabet news?"), voice: true }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Alphabet grew.");
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain(
      "<spoken_answer>",
    );
  });

  it("keeps the normal answer style for a typed question", async () => {
    const model = answer();
    substituteLanguageModel(model);

    const response = await POST(
      chatRequest({ ...question("Alphabet news?"), voice: false }),
    );
    await response.text();

    expect(response.status).toBe(200);
    expect(JSON.stringify(model.doStreamCalls[0].prompt)).not.toContain(
      "<spoken_answer>",
    );
  });

  it("lowers a configured effort above low for a spoken answer", async () => {
    configured.effort = "high";
    const model = answer();
    substituteLanguageModel(model);

    const response = await POST(
      chatRequest({ ...question("Alphabet news?"), voice: true }),
    );
    await response.text();

    expect(model.doStreamCalls[0].reasoning).toBe("low");
  });

  it("keeps the configured effort for a typed answer", async () => {
    configured.effort = "high";
    const model = answer();
    substituteLanguageModel(model);

    const response = await POST(
      chatRequest({ ...question("Alphabet news?"), voice: false }),
    );
    await response.text();

    // Unset on the call, so the model's configured effort applies.
    expect(model.doStreamCalls[0].reasoning).toBeUndefined();
  });

  it("returns 400 when voice is not a boolean and never calls the model", async () => {
    const response = await POST(
      chatRequest({ ...question("Alphabet news?"), voice: "yes" }),
    );

    expect(response.status).toBe(400);
    expect(untouchedModel.doStreamCalls).toHaveLength(0);
  });
});

describe("POST /api/chat opened on an article", () => {
  const answer = () =>
    new MockLanguageModelV4({
      modelId: "mock-model",
      doStream: [
        streamOf([
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "### Key Facts" },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage,
          },
        ]),
      ],
    });

  const withText = async (forUserId: string, text: string) => {
    const feedId = (await createFeed({ userId: forUserId })).id;
    const article = await createArticle({
      userId: forUserId,
      feedId,
      title: "Alphabet beats estimates",
    });
    await prisma.articleScrape.create({
      data: { articleId: article.id, textContent: text, author: "" },
    });
    return article;
  };

  it("grounds the chat in the article's text", async () => {
    const article = await withText(userId, "Revenue rose 12 percent.");
    const model = answer();
    substituteLanguageModel(model);

    const response = await POST(
      chatRequest({
        ...question("Summarize “Alphabet beats estimates”."),
        articleId: article.id,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Key Facts");
    const prompt = JSON.stringify(model.doStreamCalls[0].prompt);
    expect(prompt).toContain("Revenue rose 12 percent.");
    expect(prompt).toContain("<current_article");
  });

  it.each([["7"], [1.5], [0], [1e30]])(
    "returns 400 for %s, which cannot be an article id",
    async (articleId) => {
      const response = await POST(
        chatRequest({ ...question("Summarize."), articleId }),
      );

      expect(response.status).toBe(400);
      expect(untouchedModel.doStreamCalls).toHaveLength(0);
    },
  );

  it("returns 404 for another user's article and never calls the model", async () => {
    const foreign = await withText((await createUser()).id, "Secret memo.");

    const response = await POST(
      chatRequest({ ...question("Summarize."), articleId: foreign.id }),
    );

    expect(response.status).toBe(404);
    expect(untouchedModel.doStreamCalls).toHaveLength(0);
  });

  it("returns 404 for an article without article text", async () => {
    const feedId = (await createFeed({ userId })).id;
    const article = await createArticle({ userId, feedId });

    const response = await POST(
      chatRequest({ ...question("Summarize."), articleId: article.id }),
    );

    expect(response.status).toBe(404);
    expect(untouchedModel.doStreamCalls).toHaveLength(0);
  });
});
