import { AiLanguageModelFactory } from "@/lib/ai/types";
import { createAnthropic } from "@ai-sdk/anthropic";

const anthropicModel: AiLanguageModelFactory = async () => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const model = process.env.ANTHROPIC_MODEL;

  return {
    isConfigured: !!apiKey && !!model,
    create: async () => {
      const anthropic = createAnthropic({ apiKey });
      return anthropic(model!);
    },
  };
};

export default anthropicModel;
