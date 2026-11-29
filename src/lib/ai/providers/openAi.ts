"use server";

import { AiLanguageModelFactory } from "@/lib/ai/types";
import { createOpenAI } from "@ai-sdk/openai";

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
      return customBaseUrl ? openai.chat(model!) : openai(model!);
    },
  };
};

export default openAiModel;
