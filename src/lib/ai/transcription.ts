import { createOpenAI } from "@ai-sdk/openai";
import type { TranscriptionModelV4 } from "@ai-sdk/provider";

const DEFAULT_BASE_URL = "https://api.openai.com/v1";

/**
 * The OpenAI-compatible speech-to-text model that transcribes what the reader
 * says in Voice Mode, or undefined when `OPENAI_STT_MODEL` is unset. It reads
 * the environment on every call so the page and the route always agree with
 * the current config.
 */
export const getTranscriptionModel = (): TranscriptionModelV4 | undefined => {
  const model = process.env.OPENAI_STT_MODEL;
  if (!model) {
    return undefined;
  }

  // Both settings are passed explicitly. Left undefined, the SDK reads
  // OPENAI_BASE_URL and OPENAI_API_KEY, which would send the language model's
  // credentials to the speech-to-text service. No API key is required: local
  // services often run without one.
  return createOpenAI({
    baseURL: process.env.OPENAI_STT_BASE_URL || DEFAULT_BASE_URL,
    apiKey: process.env.OPENAI_STT_API_KEY ?? "",
  }).transcription(model);
};

/**
 * The language field of the service's answer, as it was sent. The SDK's own
 * `language` keeps only two-letter codes and English language names, so a
 * tag such as `de-DE` is read from the raw answer instead.
 */
const rawLanguage = (body: unknown) => {
  const language =
    typeof body === "object" && body !== null && "language" in body
      ? body.language
      : undefined;
  return typeof language === "string" ? language : undefined;
};

/**
 * Wraps `model` so the language the service reported for its last transcript
 * can be read after `transcribe`. `reportedLanguage()` prefers the SDK's
 * reading of it and falls back to the raw field.
 */
export const reportingLanguage = (model: TranscriptionModelV4) => {
  let reported: string | undefined;

  const wrapped: TranscriptionModelV4 = {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    doGenerate: async (options) => {
      const result = await model.doGenerate(options);
      reported = result.language || rawLanguage(result.response.body);
      return result;
    },
  };

  return { model: wrapped, reportedLanguage: () => reported };
};
