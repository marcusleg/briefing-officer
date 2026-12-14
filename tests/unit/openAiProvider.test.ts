import openAiModel, { parseOpenAiApi } from "@/lib/ai/providers/openAi";
import logger from "@/lib/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("parseOpenAiApi", () => {
  it("means the default when unset or empty", () => {
    expect(parseOpenAiApi(undefined)).toBeUndefined();
    expect(parseOpenAiApi("")).toBeUndefined();
    expect(parseOpenAiApi("   ")).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each(["responses", "chat"])("accepts %s", (api) => {
    expect(parseOpenAiApi(api)).toBe(api);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("ignores case and surrounding whitespace", () => {
    expect(parseOpenAiApi("  Responses \n")).toBe("responses");
  });

  it("means the default and warns on an unknown value", () => {
    expect(parseOpenAiApi("completions")).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      { value: "completions", accepted: ["responses", "chat"] },
      expect.stringContaining("OPENAI_API"),
    );
  });
});

describe("OpenAI language model", () => {
  const customBaseUrl = "https://llm.example/v1";

  const createProvider = async () => {
    const factory = await openAiModel();
    const model = await factory.create();
    return typeof model === "string" ? model : model.provider;
  };

  beforeEach(() => {
    vi.stubEnv("OPENAI_API_KEY", "test");
    vi.stubEnv("OPENAI_MODEL", "test-model");
    vi.stubEnv("OPENAI_BASE_URL", undefined);
    vi.stubEnv("OPENAI_API", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    { api: undefined, baseUrl: undefined, provider: "openai.responses" },
    { api: undefined, baseUrl: customBaseUrl, provider: "openai.chat" },
    { api: "", baseUrl: undefined, provider: "openai.responses" },
    { api: "", baseUrl: customBaseUrl, provider: "openai.chat" },
    { api: "responses", baseUrl: undefined, provider: "openai.responses" },
    { api: "responses", baseUrl: customBaseUrl, provider: "openai.responses" },
    { api: "chat", baseUrl: undefined, provider: "openai.chat" },
    { api: "chat", baseUrl: customBaseUrl, provider: "openai.chat" },
    { api: "completions", baseUrl: customBaseUrl, provider: "openai.chat" },
    { api: "completions", baseUrl: undefined, provider: "openai.responses" },
  ])(
    "uses $provider with OPENAI_API=$api and OPENAI_BASE_URL=$baseUrl",
    async ({ api, baseUrl, provider }) => {
      vi.stubEnv("OPENAI_API", api);
      vi.stubEnv("OPENAI_BASE_URL", baseUrl);

      expect(await createProvider()).toBe(provider);
    },
  );
});
