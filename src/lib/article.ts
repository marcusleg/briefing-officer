import { ArticleStatus } from "@/generated/prisma/client";

/**
 * Whether an article's status still counts as being in the inbox — i.e. not
 * yet dismissed or filtered.
 *
 * `READ_LATER` belongs here alongside `UNREAD`: saving an article for later
 * does not remove it from the reader's queue, it just defers it. `DISMISSED` and
 * `FILTERED` are the states an article leaves the inbox for.
 */
export const isInInbox = (status: ArticleStatus): boolean =>
  status === "UNREAD" || status === "READ_LATER";

/** Written to `filterReason` when the reader rejects an article by hand. */
export const READER_FILTER_REASON = "You marked this as not interested.";

/** Shown for a filtered article whose verdict came without a reason. */
export const FEED_FILTER_REASON = "Filtered against this feed's keywords.";
