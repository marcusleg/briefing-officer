import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import { POST } from "@/app/api/spoken-language/route";
import type { ReasoningEffort } from "@/lib/ai/reasoningEffort";
import { substituteLanguageModel } from "@/lib/ai/writer";
import { auth } from "@/lib/auth";
import { MockLanguageModelV4 } from "ai/test";
import { createUser } from "../helpers/factories";
import { answering, promptOf } from "../helpers/languageModel";

const languageRequest = (body: unknown) =>
  new Request("http://localhost/api/spoken-language", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(async () => {
  const reader = await createUser();
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: reader.id },
  } as never);
});

afterEach(() => {
  substituteLanguageModel(undefined);
  configured.effort = "provider-default";
});

describe("POST /api/spoken-language", () => {
  it("returns the language the model detects in the transcript", async () => {
    const model = answering({ language: "de" });
    substituteLanguageModel(model);

    const response = await POST(
      languageRequest({ text: "Was gibt es Neues?" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ language: "de" });
    expect(promptOf(model.doGenerateCalls[0])).toContain("Was gibt es Neues?");
  });

  it("detects with at most low reasoning effort", async () => {
    configured.effort = "high";
    const model = answering({ language: "de" });
    substituteLanguageModel(model);

    await POST(languageRequest({ text: "Was gibt es Neues?" }));

    expect(model.doGenerateCalls[0].reasoning).toBe("low");
  });

  it("reduces a detected language tag to its language", async () => {
    substituteLanguageModel(answering({ language: "de-AT" }));

    const response = await POST(languageRequest({ text: "Servus." }));

    expect(await response.json()).toEqual({ language: "de" });
  });

  it("falls back to English when the language cannot be determined", async () => {
    substituteLanguageModel(answering({ language: "und" }));

    const response = await POST(languageRequest({ text: "Hmm." }));

    expect(await response.json()).toEqual({ language: "en" });
  });

  it("falls back to English when the detection fails", async () => {
    substituteLanguageModel(
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error("model down");
        },
      }),
    );

    const response = await POST(languageRequest({ text: "Hmm." }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ language: "en" });
  });

  it.each([
    { name: "no JSON", body: "Hmm." },
    { name: "no text", body: {} },
    { name: "text that is not a string", body: { text: 3 } },
    { name: "blank text", body: { text: "   " } },
    { name: "text over 4096 characters", body: { text: "a".repeat(4097) } },
  ])("returns 400 for $name and never calls the model", async ({ body }) => {
    const model = answering({ language: "de" });
    substituteLanguageModel(model);

    const response = await POST(languageRequest(body));

    expect(response.status).toBe(400);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("returns 401 without a session and never calls the model", async () => {
    const model = answering({ language: "de" });
    substituteLanguageModel(model);
    vi.mocked(auth.api.getSession).mockResolvedValue(null as never);

    const response = await POST(languageRequest({ text: "Hmm." }));

    expect(response.status).toBe(401);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});
