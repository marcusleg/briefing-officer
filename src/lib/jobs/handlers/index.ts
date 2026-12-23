import { JobKind } from "@/generated/prisma/client";
import { ingestArticle, ingestFeed } from "@/lib/ingest";
import { fetchFeedIconJob } from "@/lib/jobs/handlers/fetchFeedIconJob";

/** What a handler is told about the attempt it runs in. */
export interface JobAttempt {
  /** Whether the job is given up, not retried, when this attempt fails. */
  isLastAttempt: boolean;
}

/**
 * Resolves to the id of the user whose open pages should update, or null when
 * none should, such as when the target no longer exists.
 */
export type JobHandler = (
  targetId: number,
  attempt: JobAttempt,
) => Promise<string | null>;

export const handlers: Record<JobKind, JobHandler> = {
  // Ingest reports the Reader whose feed or article it was: the one to notify.
  REFRESH_FEED: ingestFeed,
  PROCESS_ARTICLE: ingestArticle,
  FETCH_FEED_ICON: fetchFeedIconJob,
};
