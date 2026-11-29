import { FeedFilterKind } from "@/generated/prisma/client";
import { writeLead } from "@/lib/ai/lead";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";
import { applyFilterDecision } from "@/lib/triage";

/**
 * Writes the article's lead, stores it with the article's language and, when
 * the model excludes the article, files it as Filtered. Returns the lead.
 */
export const generateAiLead = async (articleId: number) => {
  const article = await prisma.article.findUniqueOrThrow({
    include: { feed: { include: { filters: true } }, scrape: true },
    where: { id: articleId },
  });

  const keywordsOfKind = (kind: FeedFilterKind) =>
    article.feed.filters
      .filter((filter) => filter.kind === kind)
      .map((filter) => filter.text);

  const { lead, language, exclusionReason } = await writeLead({
    userId: article.userId,
    articleId,
    title: article.title,
    text: article.scrape?.textContent ?? "",
    interests: keywordsOfKind("INTEREST"),
    disinterests: keywordsOfKind("DISINTEREST"),
  });

  // A verdict only lands on an article still UNREAD: the reader may have saved,
  // dismissed or filtered it while the model was writing, or before a retried
  // job ran. The verdict is filed before the lead so the inbox never shows an
  // article it is about to drop.
  const appliedFilter =
    exclusionReason !== null &&
    (await applyFilterDecision(article.userId, articleId, exclusionReason));

  // One nested write, so the language cannot drift out of step with the lead
  // it was determined alongside.
  await prisma.article.update({
    where: { id: articleId },
    data: {
      language,
      lead: {
        upsert: {
          create: { text: lead },
          update: { text: lead },
        },
      },
    },
  });

  logger.info(
    {
      articleId,
      feedId: article.feedId,
      language,
      filtered: exclusionReason !== null,
      appliedFilter,
    },
    "AI lead stored.",
  );

  return lead;
};
