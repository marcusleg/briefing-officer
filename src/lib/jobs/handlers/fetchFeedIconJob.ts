import { findFeedIcon } from "@/lib/feedIcon";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";

/**
 * Looks up the feed's icon and stores it. The check time is stamped whether or
 * not an icon turned up, so the scheduler waits a full interval before trying
 * again, and a failed lookup keeps the icon found earlier. The job itself never
 * fails, since a retry minutes later would rarely find what this one missed.
 * Resolves to the owning user's id when an icon was stored, so their open
 * pages show it, and to null otherwise.
 */
export const fetchFeedIconJob = async (feedId: number) => {
  const feed = await prisma.feed.findUnique({
    where: { id: feedId },
    select: { id: true, link: true, userId: true },
  });
  if (!feed) {
    logger.info({ feedId }, "Skipping icon lookup: feed no longer exists.");
    return null;
  }

  const icon = await findFeedIcon(feed.link).catch((error: unknown) => {
    logger.warn({ err: error, feedId }, "Failed to look up feed icon.");
    return null;
  });

  // Stored only while the feed still has the link that was looked up. A feed
  // deleted or pointed at another website meanwhile is left alone, and an
  // edited one keeps the unchecked state that queues its next lookup.
  const stored = await prisma.$transaction(async (tx) => {
    const { count } = await tx.feed.updateMany({
      where: { id: feed.id, link: feed.link },
      data: { iconCheckedAt: new Date() },
    });
    if (count === 0 || !icon) {
      return false;
    }
    await tx.feedIcon.upsert({
      where: { feedId: feed.id },
      create: { feedId: feed.id, data: icon.data, type: icon.type },
      update: { data: icon.data, type: icon.type },
    });
    return true;
  });

  return stored ? feed.userId : null;
};
