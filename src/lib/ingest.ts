import { Prisma } from "@/generated/prisma/client";
import { writeLead } from "@/lib/ai/lead";
import { keywordsOfKind } from "@/lib/feedFilters";
import { enqueueMany } from "@/lib/jobs/jobRepository";
import logger from "@/lib/logger";
import { FetchRefusedError } from "@/lib/network/fetchGuard";
import prisma from "@/lib/prismaClient";
import { readFeed } from "@/lib/readFeed";
import { scrapeArticle } from "@/lib/scraper";
import { indexArticle } from "@/lib/search/articleIndexing";
import { applyFilterDecision } from "@/lib/triage";
import { restoreWindows1252 } from "@/lib/xmlText";

/**
 * Ingest: how an article enters a Reader's feed and gets its Lead and filter
 * decision. It takes two steps, each run by a job: `ingestFeed` for a
 * REFRESH_FEED job and `ingestArticle` for each PROCESS_ARTICLE job.
 *
 * The rules live here so both steps keep them:
 *
 * - A refresh queues an article once: only while it is not known yet. One
 *   already known only gets its comments link and byline brought up to date.
 * - An article stored under the link an entry was read by before htmlparser2
 *   12, and carrying that entry's title, is moved to the link read now before
 *   the refresh decides what is known. It is the same article, so it keeps its
 *   triage and its Lead.
 * - The Source is not scraped again once its Article Text is stored. A run
 *   that finds it, as a retry does, writes the Lead from it.
 * - A scrape that fails also fails the step, so its job is retried, and no Lead
 *   is written meanwhile: once an article has a Lead, nothing queues it again.
 * - An article whose Source can't be scraped on the job's last attempt still
 *   gets a Lead, written from its title alone. So does one whose Source is in
 *   a denied network, at once: a retry would be refused as well.
 * - A Lead that can't be written fails the step, so its job is retried.
 * - The filter decision is filed before the Lead is stored, so the inbox never
 *   shows the Lead of an article it is about to drop.
 * - A filter decision only lands on an article that is still Unread: the
 *   Reader may have triaged it while the Lead was being written, or before a
 *   retry ran.
 * - A failure of the search index does not fail the step: a retry would write,
 *   and bill, another Lead. The next `syncSearchIndex` adds what is missing.
 * - An article deleted along the way ends its step quietly: nothing is stored
 *   for it, and there is no Reader to notify.
 */

const isRecordNotFound = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2025";

/**
 * Reads the feed, stores the articles it lists and queues a PROCESS_ARTICLE job
 * for each one that is new. Resolves to the id of the Reader whose feed it is,
 * or to null when the feed no longer exists. Throws, leaving the feed's last
 * fetch time as it was, when the feed can't be read.
 */
export const ingestFeed = async (feedId: number): Promise<string | null> => {
  const feed = await prisma.feed.findUnique({ where: { id: feedId } });
  if (!feed) {
    logger.info({ feedId }, "Skipping refresh: feed no longer exists.");
    return null;
  }
  const loggedFeed = { id: feed.id, title: feed.title, link: feed.link };

  logger.debug({ feedId, feedTitle: feed.title }, "Refreshing feed.");

  const readResult = await readFeed(feed.link);
  if (!readResult) {
    logger.error({ feed: loggedFeed }, "Unable to parse feed.");
    throw new Error("Unable to parse feed.");
  }

  const titleByKnownLink = new Map(
    (
      await prisma.article.findMany({
        where: { feedId: feed.id, userId: feed.userId },
        select: { link: true, title: true },
      })
    ).map((article) => [article.link, article.title]),
  );

  // An article stored under the link htmlparser2 read an entry by before 12 is
  // that entry's article, so move it to the link read now. Without this the
  // upsert below does not recognize it and stores the entry a second time,
  // leaving the Reader's triage on the first copy and billing a Lead for the
  // second.
  //
  // The former link alone does not say it is the same article: an entry points
  // rel="related" or rel="via" at another article on purpose, and that article
  // may be stored. The title has to match as well. A title the publisher
  // edited meanwhile fails the test, which stores the entry again -- the
  // behavior without the move at all.
  //
  // The stored title is read through the Windows-1252 mapping so that a title
  // holding the control characters themselves still matches, as one stored by
  // a build of this application that had the parser upgrade but not the
  // mapping does.
  for (const item of readResult.items) {
    if (!item.formerLink || titleByKnownLink.has(item.link)) continue;

    const storedTitle = titleByKnownLink.get(item.formerLink);
    if (
      storedTitle === undefined ||
      restoreWindows1252(storedTitle) !== item.title
    ) {
      continue;
    }

    await prisma.article.update({
      where: {
        userId_feedId_link: {
          userId: feed.userId,
          feedId: feed.id,
          link: item.formerLink,
        },
      },
      data: { link: item.link },
    });
    titleByKnownLink.delete(item.formerLink);
    titleByKnownLink.set(item.link, storedTitle);

    logger.info(
      { feed: loggedFeed, from: item.formerLink, to: item.link },
      "Moved an article to the link its entry is now read by.",
    );
  }

  const upserts = await Promise.allSettled(
    readResult.items.map(({ formerLink: _formerLink, ...article }) =>
      prisma.article.upsert({
        where: {
          userId_feedId_link: {
            userId: feed.userId,
            feedId: feed.id,
            link: article.link,
          },
        },
        create: { ...article, feedId: feed.id, userId: feed.userId },
        update: {
          commentsLink: article.commentsLink,
          author: article.author,
        },
      }),
    ),
  );

  const newArticleIds: number[] = [];
  upserts.forEach((upsert, index) => {
    const item = readResult.items[index];
    if (upsert.status === "rejected") {
      logger.error(
        {
          err: upsert.reason,
          feed: loggedFeed,
          article: { title: item.title, link: item.link },
        },
        "Failed to store article.",
      );
    } else if (!titleByKnownLink.has(upsert.value.link)) {
      newArticleIds.push(upsert.value.id);
    }
  });

  await enqueueMany("PROCESS_ARTICLE", newArticleIds);

  await prisma.feed.update({
    where: { id: feed.id },
    data: { lastFetched: new Date() },
  });

  logger.info(
    { feed: loggedFeed, numberOfNewArticles: newArticleIds.length },
    "Feed refreshed. New articles queued for processing.",
  );

  return feed.userId;
};

const skipGoneArticle = (articleId: number) => {
  logger.info({ articleId }, "Skipping article: it no longer exists.");
  return null;
};

/**
 * Scrapes the article's Source, has its Lead written together with the filter
 * decision, stores both with the article's language and adds the article to the
 * search index. Resolves to the id of the Reader whose article it is, or to
 * null when the article no longer exists. Throws when the Lead can't be
 * written, and when the scrape fails in a way that a later attempt may not:
 * `isLastAttempt` says that there is none, so the Lead is written regardless.
 */
export const ingestArticle = async (
  articleId: number,
  { isLastAttempt = false }: { isLastAttempt?: boolean } = {},
): Promise<string | null> => {
  const listed = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      title: true,
      link: true,
      scrape: { select: { articleId: true } },
    },
  });
  if (!listed) {
    return skipGoneArticle(articleId);
  }

  let retryableError: unknown;
  if (!listed.scrape) {
    try {
      await scrapeArticle(articleId, listed.link);
    } catch (error) {
      logger.error(
        {
          err: error,
          article: { id: articleId, title: listed.title, link: listed.link },
        },
        "Failed to scrape article.",
      );
      if (!isLastAttempt && !(error instanceof FetchRefusedError)) {
        retryableError = error;
      }
    }
  }

  // Read once the scrape is over: it gives the Article Text, and nothing is
  // written, or billed, for an article deleted meanwhile. A failed scrape fails
  // the step only after this, so that such an article is not retried.
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    include: { feed: { include: { filters: true } }, scrape: true },
  });
  if (!article) {
    return skipGoneArticle(articleId);
  }
  if (retryableError) {
    throw retryableError;
  }

  const { lead, language, exclusionReason } = await writeLead({
    userId: article.userId,
    articleId,
    title: article.title,
    text: article.scrape?.textContent ?? "",
    interests: keywordsOfKind(article.feed.filters, "INTEREST"),
    disinterests: keywordsOfKind(article.feed.filters, "DISINTEREST"),
  });

  const appliedFilter =
    exclusionReason !== null &&
    (await applyFilterDecision(article.userId, articleId, exclusionReason));

  try {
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
  } catch (error) {
    if (isRecordNotFound(error)) {
      return skipGoneArticle(articleId);
    }
    throw error;
  }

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

  try {
    await indexArticle(articleId);
  } catch (error) {
    logger.error(
      { err: error, article: { id: articleId } },
      "Failed to index article for search.",
    );
  }

  return article.userId;
};
