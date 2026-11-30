/**
 * The language a question spoken in Voice Mode is in, so its answer can be
 * read aloud in it.
 */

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

/** Asks the language model which language `transcript` is in. */
const detectLanguage = async (transcript: string, userId: string) => {
  try {
    const { language } = await writeObject({
      userId,
      purpose: "spoken language",
      schema: detectionSchema,
      instructions:
        "Determine the language the reader's spoken question is written in. It was transcribed from speech, so it may lack punctuation or contain misheard words.",
      prompt: `<question>\n${transcript}\n</question>`,
    });
    return normalizeLanguage(language);
  } catch {
    // The writer logs the failure. The question is still answered, and read
    // in English.
    return null;
  }
};

/**
 * The language of a spoken question as an ISO 639-1 code. The one the
 * speech-to-text service reported is used when it holds one. Some services
 * report none, or only for longer recordings, and then the language model
 * determines it from the transcript. A language neither establishes is
 * English.
 */
export const resolveSpokenLanguage = async ({
  reported,
  transcript,
  userId,
}: {
  /** What the speech-to-text service reported, if anything. */
  reported: string | undefined;
  transcript: string;
  /** The reader the detection's tokens are recorded for. */
  userId: string;
}): Promise<string> => {
  const language =
    normalizeLanguage(reported) ??
    (transcript === "" ? null : await detectLanguage(transcript, userId));

  return language ?? DEFAULT_LANGUAGE;
};
