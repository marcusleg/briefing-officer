import type { FeedFilterKind } from "@/generated/prisma/client";

/**
 * Seeded into every new feed's disinterest list, as data rather than enforced
 * in code, so the reader can delete them: they are only a good guess.
 */
export const DEFAULT_DISINTERESTS = [
  "advertisements",
  "sponsored posts",
] as const;

/** The keywords of one kind among a Feed Filter's rows, in the rows' order. */
export const keywordsOfKind = (
  filters: { kind: FeedFilterKind; text: string }[],
  kind: FeedFilterKind,
): string[] =>
  filters.filter((filter) => filter.kind === kind).map((filter) => filter.text);

/**
 * Entries arrive from seeded defaults, the "not interested" popover and the
 * feed form, so duplicates are a matter of time. This pass lets `createMany`
 * be used at all: Prisma's SQLite connector does not support `skipDuplicates`.
 * The database's unique constraint is the backstop.
 *
 * Comparison is case-insensitive, and the first spelling is stored: the reader
 * typed it that way, and the model reads it either way.
 */
export const dedupeKeywords = (entries: string[]): string[] => {
  const seen = new Set<string>();

  return entries.reduce<string[]>((kept, entry) => {
    const text = entry.trim();
    const key = text.toLowerCase();

    if (text === "" || seen.has(key)) {
      return kept;
    }

    seen.add(key);
    return [...kept, text];
  }, []);
};

/**
 * Insertion order means nothing to a reader scanning a keyword list, and makes
 * an entry hard to find once the list grows. Alphabetical order gives a fixed
 * place to look.
 *
 * Case-insensitive and locale-aware, so "Zebra" sorts after "apple", not
 * before it. Returns a new array.
 */
export const sortKeywords = (entries: string[]): string[] =>
  [...entries].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );

/**
 * The two lists in one sentence, shown under the fields that produce them.
 *
 * The mode is derived rather than selected: a first interest entry silently
 * narrows the feed from everything to only that. Reading this sentence before
 * saving turns that from a surprise into a choice.
 */
export const describeFilters = (
  interests: string[],
  disinterests: string[],
): string => {
  if (interests.length === 0 && disinterests.length === 0) {
    return "No filtering — every article from this feed is kept.";
  }

  if (interests.length === 0) {
    return `Everything except ${disinterests.join(", ")}.`;
  }

  if (disinterests.length === 0) {
    return `Only ${interests.join(", ")}.`;
  }

  return `Only ${interests.join(", ")}, except ${disinterests.join(", ")}.`;
};
