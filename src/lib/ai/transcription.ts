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
