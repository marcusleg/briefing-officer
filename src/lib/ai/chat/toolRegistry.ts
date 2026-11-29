import type { ArticleStatus } from "@/generated/prisma/client";
import type {
  GetArticleOutput,
  SearchArticlesOutput,
  SetArticleStatusOutput,
} from "@/lib/ai/chat/articleTools";
import type { DeepPartial } from "ai";
import { z } from "zod";

/**
 * Every chat tool, declared once: what the model is told about it, its input,
 * whether the reader approves each call, what earlier turns keep of its
 * output and how the chat describes it. What a tool does lives in
 * `articleTools` and is bound to a user in `tools`.
 *
 * Runs in the browser too, so it imports no server code.
 */

/**
 * What earlier turns keep of an article a tool returned. Every article a tool
 * returns has this shape; the answers cite the `path`.
 */
export const articleReference = z.object({
  id: z.number(),
  title: z.string(),
  path: z.string(),
});
export type ArticleReference = z.infer<typeof articleReference>;

const asReference = (value: unknown): ArticleReference | undefined =>
  articleReference.safeParse(value).data;

/** "1 article", "3 articles". */
export const articleCount = (count: number) =>
  count === 1 ? "1 article" : `${count} articles`;

interface StatusTarget {
  /** What the input schema tells the model this status does. */
  meaning: string;
  /** The change as the system prompt lists it among the others. */
  inPrompt: string;
  /** How the status-change card words a change to this status. */
  card: {
    propose: (count: number) => string;
    already: string;
    applied: (count: number) => string;
    declined: (count: number) => string;
  };
}

/** The statuses the chat may set. Archiving and Not Interested stay manual. */
const statusTargets = {
  DISMISSED: {
    meaning: "DISMISSED dismisses",
    inPrompt: "dismiss articles",
    card: {
      propose: (n) => `Dismiss ${articleCount(n)}?`,
      already: "already dismissed",
      applied: (n) => `Dismissed ${articleCount(n)}`,
      declined: (n) => `You declined: dismiss ${articleCount(n)}`,
    },
  },
  UNREAD: {
    meaning: "UNREAD puts back in the inbox (also off Read later)",
    inPrompt: "mark them unread",
    card: {
      propose: (n) => `Mark ${articleCount(n)} as unread?`,
      already: "already unread",
      applied: (n) => `Marked ${articleCount(n)} as unread`,
      declined: (n) => `You declined: mark ${articleCount(n)} as unread`,
    },
  },
  READ_LATER: {
    meaning: "READ_LATER saves for later",
    inPrompt: "save them for later",
    card: {
      propose: (n) => `Save ${articleCount(n)} for later?`,
      already: "already saved for later",
      applied: (n) => `Saved ${articleCount(n)} for later`,
      declined: (n) => `You declined: save ${articleCount(n)} for later`,
    },
  },
} satisfies Partial<Record<ArticleStatus, StatusTarget>>;

export type ChatStatusTarget = keyof typeof statusTargets;

export const CHAT_STATUS_TARGETS = Object.keys(statusTargets) as [
  ChatStatusTarget,
  ...ChatStatusTarget[],
];

/** Keeps one confirmation card readable. */
export const MAX_STATUS_CHANGE_IDS = 50;

/** How the chat's activity line describes a call while and after it runs. */
interface ActivityWording<Input, Output> {
  running: (input: DeepPartial<Input> | undefined) => string;
  done: (input: DeepPartial<Input> | undefined, output: Output) => string;
  failed: string;
  /** The titles of the articles a finished call found, if it lists any. */
  found?: (output: Output) => string[];
}

interface ToolDeclaration<Schema extends z.ZodType, Output> {
  /** What the model is told the tool does. */
  description: string;
  inputSchema: Schema;
  /**
   * What earlier turns keep of an output; without it, all of it. Outputs
   * that clients send back are not validated, so it checks what it reads.
   */
  compact?: (output: Output) => unknown;
}

/** A tool that only reads, shown as a line in the chat's activity. */
const activityTool =
  <Output>() =>
  <Schema extends z.ZodType>(
    declaration: ToolDeclaration<Schema, Output> & {
      activity: ActivityWording<z.output<Schema>, Output>;
    },
  ) => ({
    ...declaration,
    needsApproval: false as const,
  });

/** A tool that changes something, shown as a card the reader approves. */
const approvalTool =
  <Output>() =>
  <Schema extends z.ZodType>(declaration: ToolDeclaration<Schema, Output>) => ({
    ...declaration,
    needsApproval: true as const,
  });

const MAX_RESULTS_SHOWN = 5;

const searchArticlesInput = z.object({
  terms: z
    .array(z.string().min(1))
    .min(1)
    .max(10)
    .describe(
      "Words, names, phrases, abbreviations or stock tickers to look for. Articles matching more terms rank higher, so include synonyms.",
    ),
  from: z.iso
    .date()
    .optional()
    .describe("Earliest publication date, YYYY-MM-DD, inclusive."),
  to: z.iso
    .date()
    .optional()
    .describe("Latest publication date, YYYY-MM-DD, inclusive."),
  sort: z
    .enum(["relevance", "newest", "oldest"])
    .default("relevance")
    .describe('"oldest" finds when something first appeared.'),
  status: z
    .enum(["UNREAD", "READ_LATER", "DISMISSED", "FILTERED"])
    .optional()
    .describe(
      "Only articles with this reading status, e.g. DISMISSED for articles the reader is done with.",
    ),
  archived: z
    .boolean()
    .optional()
    .describe("Only archived (true) or only unarchived (false) articles."),
  limit: z.number().int().min(1).max(25).default(10),
});

type SearchInput = DeepPartial<z.output<typeof searchArticlesInput>>;

const searchedTerms = (input: SearchInput | undefined) =>
  (input?.terms ?? [])
    .filter((term): term is string => typeof term === "string" && !!term)
    .join(", ");

const searchedRange = (input: SearchInput | undefined) => {
  const from = input?.from;
  const to = input?.to;
  return from || to ? ` · ${from ?? "…"} – ${to ?? "today"}` : "";
};

export const chatTools = {
  searchArticles: activityTool<SearchArticlesOutput>()({
    description:
      "Full-text search over the reader's articles (title, lead and article text). Returns the best matches with their lead, a snippet and a link path.",
    inputSchema: searchArticlesInput,
    compact: (output) =>
      "results" in output && Array.isArray(output.results)
        ? { results: output.results.flatMap((r) => asReference(r) ?? []) }
        : output,
    activity: {
      running: (input) => `Searching: ${searchedTerms(input)}…`,
      done: (input, output) =>
        "error" in output
          ? "Search failed"
          : `Searched: ${searchedTerms(input)}${searchedRange(input)}`,
      failed: "Search failed",
      found: (output) =>
        "error" in output
          ? []
          : output.results
              .slice(0, MAX_RESULTS_SHOWN)
              .map((result) => result.title),
    },
  }),
  getArticle: activityTool<GetArticleOutput>()({
    description:
      "Returns one article's text by id: the scraped article text, or the feed's description when scraping failed. Use it when the lead and snippet from searchArticles are not enough.",
    inputSchema: z.object({
      id: z.number().int().describe("An article id from searchArticles."),
    }),
    compact: (output) => asReference(output) ?? output,
    activity: {
      running: () => "Opening an article…",
      done: (_input, output) =>
        "error" in output ? "Article not found" : `Read: ${output.title}`,
      failed: "Could not open the article",
    },
  }),
  setArticleStatus: approvalTool<SetArticleStatusOutput>()({
    description:
      "Changes the reading status of the reader's articles. The reader sees the articles and approves or declines before anything changes. Returns how many changed, how many already had that status and how many were not found.",
    inputSchema: z.object({
      ids: z
        .array(z.number().int())
        .min(1)
        .max(MAX_STATUS_CHANGE_IDS)
        .describe("Article ids from searchArticles or getArticle."),
      status: z
        .enum(CHAT_STATUS_TARGETS)
        .describe(
          `${CHAT_STATUS_TARGETS.map((status) => statusTargets[status].meaning).join(", ")}.`,
        ),
    }),
  }),
};

export type ChatToolName = keyof typeof chatTools;

export type ActivityToolName = {
  [Name in ChatToolName]: (typeof chatTools)[Name] extends { activity: object }
    ? Name
    : never;
}[ChatToolName];

/** Each tool's name, for text that mentions it, such as the system prompt. */
export const toolNames = Object.fromEntries(
  Object.keys(chatTools).map((name) => [name, name]),
) as { [Name in ChatToolName]: Name };

export const isChatToolName = (name: string): name is ChatToolName =>
  Object.hasOwn(chatTools, name);

/** The approval rule of every tool the reader approves before it runs. */
export const chatToolApproval = Object.fromEntries(
  Object.entries(chatTools).flatMap(([name, declaration]) =>
    declaration.needsApproval ? [[name, "user-approval"]] : [],
  ),
) as Partial<Record<ChatToolName, "user-approval">>;

/** How the status-change card words a change to `status`. */
export const statusChangeWording = (status: ChatStatusTarget) =>
  statusTargets[status].card;

/** The status changes the chat offers, as the system prompt lists them. */
export const statusChangesInPrompt = (() => {
  const changes = CHAT_STATUS_TARGETS.map(
    (status) => statusTargets[status].inPrompt,
  );
  return `${changes.slice(0, -1).join(", ")} or ${changes.at(-1)}`;
})();
