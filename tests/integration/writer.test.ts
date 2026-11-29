import {
  NoLanguageModelError,
  streamToReader,
  substituteLanguageModel,
  writeObject,
} from "@/lib/ai/writer";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createUser } from "../helpers/factories";

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const stop = { unified: "stop", raw: undefined } as const;

const answering = (text: string) =>
  new MockLanguageModelV4({
    modelId: "mock-model",
    doGenerate: {
      content: [{ type: "text", text }],
      finishReason: stop,
      usage,
      warnings: [],
    },
  });

const streaming = (...steps: LanguageModelV4StreamPart[][]) =>
  new MockLanguageModelV4({
    modelId: "mock-model",
    doStream: steps.map((chunks) => ({
      stream: simulateReadableStream({ chunks }),
    })),
  });

const textStep = (text: string): LanguageModelV4StreamPart[] => [
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: text },
  { type: "text-end", id: "t1" },
  { type: "finish", finishReason: stop, usage },
];

const schema = z.object({ lead: z.string() });

let userId: string;

beforeEach(async () => {
  userId = (await createUser()).id;
});

afterEach(() => {
  substituteLanguageModel(undefined);
  vi.unstubAllEnvs();
});

describe("writeObject", () => {
  it("returns the object, records the reader's tokens and logs the generation", async () => {
    const model = answering(JSON.stringify({ lead: "Rates rose." }));
    substituteLanguageModel(model);

    const object = await writeObject({
      userId,
      purpose: "lead",
      context: { articleId: 7 },
      schema,
      instructions: "You are an editor.",
      prompt: "Write the lead.",
    });

    expect(object).toEqual({ lead: "Rates rose." });
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt).toContain("You are an editor.");
    expect(prompt).toContain("Write the lead.");
    expect(await prisma.tokenUsage.findMany()).toEqual([
      expect.objectContaining({
        userId,
        model: "mock-model",
        inputTokens: 10,
        outputTokens: 5,
      }),
    ]);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: "lead",
        articleId: 7,
        userId,
        model: "mock-model",
      }),
      "AI generation finished.",
    );
  });

  it("logs and rethrows when the model's answer does not match the schema", async () => {
    substituteLanguageModel(answering("not json"));

    await expect(
      writeObject({ userId, purpose: "lead", schema, prompt: "Write." }),
    ).rejects.toThrow();

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "lead", userId }),
      "AI generation failed.",
    );
    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe("streamToReader", () => {
  it("streams the text, records each step's tokens and logs the generation", async () => {
    substituteLanguageModel(streaming(textStep("Hello")));

    const result = await streamToReader(
      { userId, purpose: "chat" },
      { prompt: "Say hello." },
    );

    expect(await result.text).toBe("Hello");
    await vi.waitFor(async () => {
      expect(await prisma.tokenUsage.findMany()).toEqual([
        expect.objectContaining({ userId, inputTokens: 10, outputTokens: 5 }),
      ]);
    });
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "chat", model: "mock-model" }),
      "AI generation finished.",
    );
  });

  it("logs a failure during the stream", async () => {
    substituteLanguageModel(
      streaming([{ type: "error", error: new Error("Provider down.") }]),
    );

    const result = await streamToReader(
      { userId, purpose: "chat" },
      { prompt: "Say hello." },
    );
    await result.consumeStream();

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "chat", userId }),
      "AI generation failed.",
    );
  });
});

describe("without a configured AI provider", () => {
  beforeEach(() => {
    for (const name of [
      "ANTHROPIC_API_KEY",
      "AZURE_OPENAI_API_KEY",
      "OPENAI_API_KEY",
    ]) {
      vi.stubEnv(name, "");
    }
  });

  it("fails with a clear error and logs it", async () => {
    await expect(
      writeObject({ userId, purpose: "lead", schema, prompt: "Write." }),
    ).rejects.toThrow(NoLanguageModelError);
    await expect(
      streamToReader({ userId, purpose: "chat" }, { prompt: "Hi." }),
    ).rejects.toThrow(/No AI language model is configured/);

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "chat" }),
      "AI generation unavailable: no AI provider is configured.",
    );
  });

  it("chooses a provider configured after the module was imported", async () => {
    vi.stubEnv("OPENAI_API_KEY", "key");
    vi.stubEnv("OPENAI_MODEL", "gpt-test");

    const result = await streamToReader(
      { userId, purpose: "chat" },
      { prompt: "Hi.", abortSignal: AbortSignal.abort() },
    );

    expect(logger.error).not.toHaveBeenCalledWith(
      expect.anything(),
      "AI generation unavailable: no AI provider is configured.",
    );
    await result.consumeStream();
  });
});
