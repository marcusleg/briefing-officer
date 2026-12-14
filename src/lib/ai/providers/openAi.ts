import { AiLanguageModelFactory } from "@/lib/ai/types";
import logger from "@/lib/logger";
import { createOpenAI } from "@ai-sdk/openai";

const openAiApis = ["responses", "chat"] as const;

type OpenAiApi = (typeof openAiApis)[number];

/**
 * `undefined` means the default API, which an unknown value also falls back to,
 * with a warning rather than stopping the server.
 */
export const parseOpenAiApi = (
  value: string | undefined,
): OpenAiApi | undefined => {
  const normalized = value?.trim().toLowerCase();

  if (!normalized) {
    return undefined;
  }

  const api = openAiApis.find((accepted) => accepted === normalized);

  if (!api) {
    logger.warn(
      { value, accepted: openAiApis },
      "Unknown OPENAI_API; using the default API.",
    );
  }

  return api;
};

const openAiModel: AiLanguageModelFactory = async () => {
  const customBaseUrl = process.env.OPENAI_BASE_URL;
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL;

  return {
    isConfigured: !!apiKey && !!model,
    create: async () => {
      const openai = createOpenAI({
        baseURL: customBaseUrl ?? "https://api.openai.com/v1",
        apiKey: apiKey,
      });

      // OpenAI-compatible services implement Chat Completions reliably but the
      // Responses API only partly; some stream tool-call arguments in a shape
      // the SDK rejects, which would end chat answers at their first search.
      const api =
        parseOpenAiApi(process.env.OPENAI_API) ??
        (customBaseUrl ? "chat" : "responses");

      return openai[api](model!);
    },
  };
};

export default openAiModel;
