/**
 * The language a question spoken in Voice Mode is in, so its answer can be
 * read aloud in it.
 */

import {
  capReasoningEffort,
  reasoningEffort,
  VOICE_REASONING_EFFORT,
} from "@/lib/ai/reasoningEffort";
import { writeObject } from "@/lib/ai/writer";
import { DEFAULT_LANGUAGE, normalizeLanguage } from "@/lib/language";
import { z } from "zod";

const detectionSchema = z.object({
  language: z
    .string()
    .describe(
      'The language as a two-letter ISO 639-1 code, for example "de". Use "und", the standard code for "undetermined", if the language cannot be established.',
    ),
});

/**
 * The language of a spoken question as an ISO 639-1 code, determined by the
 * language model from its transcript, for when the speech-to-text service
 * reported none. A language it cannot establish is English.
 */
export const detectSpokenLanguage = async (
  transcript: string,
  /** The reader the detection's tokens are recorded for. */
  userId: string,
): Promise<string> => {
  try {
    const { language } = await writeObject({
      userId,
      purpose: "spoken language",
      schema: detectionSchema,
      instructions:
        "Determine the language the reader's spoken question is written in. It was transcribed from speech, so it may lack punctuation or contain misheard words.",
      prompt: `<question>\n${transcript}\n</question>`,
      reasoning: capReasoningEffort(reasoningEffort, VOICE_REASONING_EFFORT),
    });
    return normalizeLanguage(language) ?? DEFAULT_LANGUAGE;
  } catch {
    // The writer logs the failure. The answer is read in English.
    return DEFAULT_LANGUAGE;
  }
};
