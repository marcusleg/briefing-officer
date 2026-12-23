/**
 * The lead an article gets at ingest: the prompt, the schema the model answers
 * in and how that answer is read. With feed filters it also carries the
 * model's verdict on whether the article belongs in the reader's inbox.
 */

import { inert } from "@/lib/ai/inert";
import { writeObject } from "@/lib/ai/writer";
import { FEED_FILTER_REASON } from "@/lib/article";
import { normalizeLanguage } from "@/lib/language";
import { z } from "zod";

const systemPrompt =
  "You are a professional news editor briefing a time-pressed professional readership. Write in a neutral, factual tone. Do not editorialize, express opinions, or draw conclusions not explicitly stated in the source material.";

const filterList = (name: string, entries: string[]) =>
  entries.length === 0
    ? ""
    : `
<reader_${name}>
${entries.map((entry) => `- ${entry}`).join("\n")}
</reader_${name}>
`;

/**
 * Appended only when the feed has at least one keyword, so a feed with neither
 * list produces exactly the prompt it produced before filtering existed.
 *
 * The lists are rendered as structure rather than prose because the free-text
 * profile this replaced had to be read for its polarity first: "everything
 * except X" and "only X" lived in the same field and were told apart by
 * wording, which a model got backwards. Two named lists cannot be misread for
 * each other.
 *
 * Clause 2 is the load-bearing one. A reader may write a broad interest with a
 * narrow exception ("kernel development" but not "USB drivers") or a broad
 * disinterest with a narrow exception ("politics" but yes to "politics in the
 * Faroe Islands"). No fixed precedence between the lists satisfies both;
 * specificity satisfies both.
 *
 * Clause 4 is the only thing that produces "only…" behavior. There is no mode
 * flag anywhere — a non-empty interest list is the mode.
 */
const relevanceDirective = (interests: string[], disinterests: string[]) => {
  if (interests.length === 0 && disinterests.length === 0) {
    return "";
  }

  // Only the applicable sentence is rendered, so the model is never reasoning
  // about a branch that cannot fire.
  const unmatched =
    interests.length === 0
      ? "If neither list speaks to this article, keep it."
      : "If neither list speaks to this article, exclude it — the reader named what they want, and this is not it.";

  return `

The reader has named topics they want from this feed and topics they do not.
${filterList("interests", interests)}${filterList("disinterests", disinterests)}
Your decision is whether to exclude this article from the reader's inbox. Apply
these rules in order:

1. If only one list speaks to this article, that list decides.
2. If both lists speak to it and one entry is a narrower case of the other, the
   narrower entry decides — whichever list it is in. "USB driver development"
   is narrower than "Linux kernel development"; "politics in the Faroe Islands"
   is narrower than "politics".
3. If both lists speak to it independently, neither entry refining the other,
   exclude it.
4. ${unmatched}

Judge what the article is about, not which words appear in it. An article that
merely mentions a named topic in passing is not about it.

Report one sentence of reasoning as \`exclusionReason\`, naming the entry you
applied, then your decision as \`excludeArticle\`. Write the reasoning in the
same language as the lead.`;
};

/**
 * The lead is meant to be sufficient on its own, so it reports the news rather
 * than describing the article. Asking for "what the article covers" produced
 * "The article covers…" openings in over a quarter of leads.
 *
 * Attribution examples name who someone is, never their role in the text. An
 * earlier "the author argues…" example was copied into every opinion piece,
 * and most blog posts carry no byline the model could put in its place, so
 * the prompt offers a description ("the developer of Conversations") instead.
 *
 * Significance is asked for only as facts the article states. Asking for "why
 * it is significant or timely" read as a mandatory closing sentence, and with
 * nothing in the source to fill it the model wrote one that fits any article:
 * "The development is timely for Linux users." The every-sentence-carries-a-
 * fact test rules that out in any language, where a list of banned words would
 * need translating.
 */
const buildLeadPrompt = (
  title: string,
  textContent: string,
  interests: string[],
  disinterests: string[],
) =>
  `Write the lead: one paragraph of at most 80 words that gives the reader the substance, so they can stop here if they want to.

Report the news, not the article. Open with what happened, was found, released or decided, and by whom — the way a wire-service lead does. For opinion, analysis or a personal essay, the news is the argument: open with the claim itself.

Attribute a claim only when it belongs to someone, and then say who they are: their name, or what makes them relevant ("Anthropic reports…", "a Fedora maintainer argues…", "the developer of Conversations says…"). Never call anyone "the author" or "the writer", and never refer to the article, post or text itself, in any language — the reader already knows where the lead comes from.

Follow with the details that matter most: figures, dates, decisions, who is affected, and any consequences the article itself states. Every sentence must carry a fact from the article. A sentence that could end any lead — that the topic is timely, relevant, significant or worth watching — carries none, so leave it out. If the article gives only a few facts, write a short lead; do not say what it leaves out.

Do not copy the article's opening lines verbatim. No headings, no filler.

First determine the language the article is written in and report it as a two-letter ISO 639-1 code, for example "de" for German. If the language cannot be established, report "und". Write the lead in the language you reported.${relevanceDirective(interests, disinterests)}

<article>
<title>${inert(title)}</title>
<content>
${inert(textContent)}
</content>
</article>`;

// `language` is declared before `lead` deliberately. Structured output is
// generated field by field, so the model commits to a language and then writes
// the lead in it, rather than reporting one after the fact.
//
// "und" is the registered code for "undetermined". It is described explicitly
// because it is the one permitted value that is not an ISO 639-1 code —
// "two letters, or this one three-letter word" otherwise reads as a
// contradiction and invites "un" or "unknown" instead. Nothing special-cases
// it downstream: normalizeLanguage rejects it on length, like any other
// unusable value.
const leadSchema = z.object({
  language: z
    .string()
    .describe(
      'The article\'s language as a two-letter ISO 639-1 code, for example "de". Use "und" — the standard code for "undetermined" — if the language cannot be established.',
    ),
  lead: z
    .string()
    .describe("The news itself, not a description of the article."),
});

// `exclusionReason` precedes `excludeArticle` for the same reason `language`
// precedes `lead`: structured output is generated field by field, so the model
// reasons and then commits. A boolean declared first would be a guess the
// reasoning is written to justify.
//
// The boolean is named for exclusion, not for matching. Structured output is
// steered by key names as much as by the prompt, and a name like
// `matchesInterests` inverts against the common "everything except X" profile:
// an article about none of the named topics is not a "match", so the model
// sets false and the article is filtered. Naming the decision after the
// action it triggers removes that trap.
const filteringLeadSchema = leadSchema.extend({
  exclusionReason: z
    .string()
    .describe(
      "One sentence explaining the decision, naming the part of the reader's " +
        "preferences you applied. Write it in the same language as the lead.",
    ),
  excludeArticle: z
    .boolean()
    .describe(
      "True only if the reader's preferences give a clear, positive reason to " +
        "keep this article out of their inbox. When in doubt, false.",
    ),
});

export interface WrittenLead {
  lead: string;
  /** An ISO 639-1 code, or null when the model reported none usable. */
  language: string | null;
  /**
   * Why the article should leave the reader's inbox, or null to keep it.
   * Always null for a feed without filters.
   */
  exclusionReason: string | null;
}

export const writeLead = async ({
  userId,
  articleId,
  title,
  text,
  interests,
  disinterests,
}: {
  /** The reader the lead is written for. */
  userId: string;
  articleId: number;
  title: string;
  /** The article text, or "" when it could not be scraped. */
  text: string;
  /** The feed's interest filters. */
  interests: string[];
  /** The feed's disinterest filters. */
  disinterests: string[];
}): Promise<WrittenLead> => {
  const generation = {
    userId,
    purpose: "lead",
    context: { articleId },
    instructions: systemPrompt,
    prompt: buildLeadPrompt(title, text, interests, disinterests),
  };

  // Without filters there is no verdict to ask for, and the model is never
  // shown the fields for one.
  if (interests.length === 0 && disinterests.length === 0) {
    const { lead, language } = await writeObject({
      ...generation,
      schema: leadSchema,
    });
    return {
      lead,
      language: normalizeLanguage(language),
      exclusionReason: null,
    };
  }

  const { lead, language, exclusionReason, excludeArticle } = await writeObject(
    { ...generation, schema: filteringLeadSchema },
  );
  return {
    lead,
    language: normalizeLanguage(language),
    exclusionReason: excludeArticle
      ? exclusionReason.trim() || FEED_FILTER_REASON
      : null,
  };
};
