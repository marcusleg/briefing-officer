import { ArticleStatus } from "@/generated/prisma/client";

/**
 * Whether an article's status still counts as being in the inbox. `READ_LATER`
 * does: saving an article for later defers it without removing it from the
 * reader's queue.
 */
export const isInInbox = (status: ArticleStatus): boolean =>
  status === "UNREAD" || status === "READ_LATER";

/** Written to `filterReason` when the reader rejects an article by hand. */
export const READER_FILTER_REASON = "You marked this as not interested.";

/** Shown for a filtered article whose verdict came without a reason. */
export const FEED_FILTER_REASON = "Filtered against this feed's keywords.";
