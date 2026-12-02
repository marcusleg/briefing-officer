import { JobKind } from "@/generated/prisma/client";
import { fetchFeedIconJob } from "@/lib/jobs/handlers/fetchFeedIconJob";
import { processArticleJob } from "@/lib/jobs/handlers/processArticleJob";
import { refreshFeedJob } from "@/lib/jobs/handlers/refreshFeedJob";

/**
 * Resolves to the id of the user whose open pages should update, or null when
 * none should, such as when the target no longer exists.
 */
export type JobHandler = (targetId: number) => Promise<string | null>;

export const handlers: Record<JobKind, JobHandler> = {
  REFRESH_FEED: refreshFeedJob,
  PROCESS_ARTICLE: processArticleJob,
  FETCH_FEED_ICON: fetchFeedIconJob,
};
