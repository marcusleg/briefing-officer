import anthropicModel from "@/lib/ai/providers/anthropic";
import azureOpenAiModel from "@/lib/ai/providers/azureOpenAi";
import openAiModel from "@/lib/ai/providers/openAi";
import { reasoningEffort, withReasoningEffort } from "@/lib/ai/reasoningEffort";

const languageModels = [anthropicModel, azureOpenAiModel, openAiModel];

export class NoLanguageModelError extends Error {
  constructor() {
    super(
      "No AI language model is configured: set the environment variables of Anthropic, Azure OpenAI or OpenAI.",
    );
    this.name = "NoLanguageModelError";
  }
}

/** Reads the provider settings on every call, so they always reflect the current config. */
export const getFirstConfiguredLanguageModel = async () => {
  const factory = await Promise.all(languageModels.map((factory) => factory()));
  const firstConfiguredFactory = factory.find(
    (factory) => factory.isConfigured,
  );

  if (!firstConfiguredFactory) {
    throw new NoLanguageModelError();
  }

  return withReasoningEffort(
    await firstConfiguredFactory.create(),
    reasoningEffort,
  );
};
