/**
 * The filter suggestions offered when a reader marks an article Not
 * Interested: the prompt, the schema the model answers in and how that answer
 * is read.
 */

import { inert } from "@/lib/ai/inert";
import { writeObject } from "@/lib/ai/writer";
import { z } from "zod";

// No system prompt: the lead's system prompt casts the model as a news editor writing
// previews, which is the wrong role for naming topics to exclude.
const suggestionSchema = z.object({
  suggestions: z
    .array(z.string())
    .length(3)
    .describe(
      "Three topic descriptions, ordered narrow to broad. Short noun phrases.",
    ),
});

/**
 * Three suggestions at deliberately different breadths, because breadth is
 * what decides a conflict between the two lists: an entry that is narrower
 * than an opposing one wins. Three near-synonyms would leave the reader one
 * usable choice.
 *
 * Fed the stored lead rather than the scraped article. Naming what a piece is
 * about needs eighty words, and the ingest call already paid for the long read.
 *
 * Existing interests are fed alongside the existing disinterests so the model
 * never proposes a disinterest that contradicts a topic the reader already
 * said they want from this feed. A broad suggestion is the likeliest way to
 * collide with one: "operating system internals" would swallow an interest of
 * "Linux kernel development" just as surely as proposing that phrase
 * verbatim, so the instruction covers both an exact match and a broader topic
 * that would obviously subsume one.
 */
const buildFilterSuggestionPrompt = (
  title: string,
  leadOrDescription: string,
  existingDisinterests: string[],
  existingInterests: string[],
) => {
  const alreadyExcluded =
    existingDisinterests.length === 0
      ? ""
      : `

The reader already excludes these, so do not repeat them or propose a close
rewording of one:

<already_excluded>
${existingDisinterests.map((entry) => `- ${entry}`).join("\n")}
</already_excluded>`;

  const alreadyWanted =
    existingInterests.length === 0
      ? ""
      : `

The reader explicitly wants these topics from this feed. Do not propose any of
them, and do not propose a broader topic that would obviously swallow one of
them:

<already_wanted>
${existingInterests.map((entry) => `- ${entry}`).join("\n")}
</already_wanted>`;

  return `A reader has just rejected the article below. Propose exactly three topic
descriptions they could add to a list of subjects they do not want from this
feed.

Give the three at different breadths, from narrow to broad:

1. narrow — the specific subject of this article
2. medium — the wider category it belongs to
3. broad — the general area, which would exclude a good deal more

Each must be a short noun phrase describing a subject, not an instruction and
not a sentence. Write them in the same language as the summary below. Describe
what the article is about, never the fact that the reader disliked it.${alreadyExcluded}${alreadyWanted}

<article>
<title>${inert(title)}</title>
<summary>
${inert(leadOrDescription)}
</summary>
</article>`;
};

/** Three disinterest filters to offer, ordered narrow to broad. */
export const writeFilterSuggestions = async ({
  userId,
  articleId,
  title,
  leadOrDescription,
  existingDisinterests,
  existingInterests,
}: {
  /** The reader the suggestions are written for. */
  userId: string;
  articleId: number;
  title: string;
  /** The article's lead, or its feed description when it has none. */
  leadOrDescription: string;
  /** The feed's disinterest filters. */
  existingDisinterests: string[];
  /** The feed's interest filters. */
  existingInterests: string[];
}): Promise<string[]> => {
  const { suggestions } = await writeObject({
    userId,
    purpose: "filter suggestions",
    context: { articleId },
    schema: suggestionSchema,
    prompt: buildFilterSuggestionPrompt(
      title,
      leadOrDescription,
      existingDisinterests,
      existingInterests,
    ),
  });
  return suggestions;
};
