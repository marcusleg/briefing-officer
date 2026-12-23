import { substituteLanguageModel } from "@/lib/ai/writer";
import { FEED_FILTER_REASON } from "@/lib/article";
import { ingestArticle, ingestFeed } from "@/lib/ingest";
import { backoffMs, MAX_ATTEMPTS } from "@/lib/jobs/config";
import { handlers } from "@/lib/jobs/handlers";
import { enqueueMissingLeads } from "@/lib/jobs/scheduler";
import { createWorker } from "@/lib/jobs/worker";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";
import * as searchIndex from "@/lib/search/searchIndex";
import { changeOneArticleStatus } from "@/lib/triage";
import { MockLanguageModelV4 } from "ai/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  createArticle,
  createFeed,
  createFeedFilter,
  createUser,
} from "../helpers/factories";
import { answer, answering, promptOf } from "../helpers/languageModel";

// The publisher's site: one server for the feed and the Sources it links to.

let server: Server;
let baseUrl: string;
/**
 * What the site answers on each path. Any other path is a 404, apart from
 * /unreachable.xml, whose connection the site drops.
 */
let served: Map<string, { type: string; body: string }>;
/** The paths requested, in order. */
let requested: string[];
/** What a test does when a path is requested, before the site answers it. */
let midway: { path: string; act: () => Promise<unknown> } | undefined;

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const path = request.url ?? "";
    requested.push(path);
    if (path === midway?.path) {
      await midway.act();
    }
    if (path === "/unreachable.xml") {
      response.destroy();
      return;
    }
    const page = served.get(path);
    if (!page) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader("Content-Type", page.type);
    response.end(page.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

// The site listens on loopback, which the default denies.
const deniedNetworks = process.env.FETCH_DENIED_NETWORKS;
beforeAll(() => {
  process.env.FETCH_DENIED_NETWORKS = "none";
});
afterAll(() => {
  if (deniedNetworks === undefined) {
    delete process.env.FETCH_DENIED_NETWORKS;
  } else {
    process.env.FETCH_DENIED_NETWORKS = deniedNetworks;
  }
});

// Enough text around the part a test names for the page to read as an article.
const filler =
  "The quick brown fox jumps over the lazy dog while the reporter takes notes. ";

/** Publishes an article's Source at the path, with `text` in its Article Text. */
const publish = (path: string, title: string, text: string) => {
  served.set(path, {
    type: "text/html; charset=utf-8",
    body: `<!doctype html>
<html><head><title>${title}</title></head>
<body><article><h1>${title}</h1><p>${text}</p><p>${filler.repeat(20)}</p></article></body></html>`,
  });
};

/** A feed item linking to the Source at the path. */
const item = (path: string, title: string, extra = "") => `
  <item>
    <title>${title}</title>
    <link>${baseUrl}${path}</link>
    <pubDate>${new Date().toUTCString()}</pubDate>
    ${extra}
  </item>`;

/** An Atom entry whose own link comes after the links in `before`. */
const atomEntry = (path: string, title: string, before = "") => `
  <entry>
    <title>${title}</title>
    ${before}
    <link href="${baseUrl}${path}"/>
    <id>${baseUrl}${path}</id>
    <updated>${new Date().toISOString()}</updated>
  </entry>`;

/** Makes the feed an Atom feed listing these entries from now on. */
const atomFeedLists = (...entries: string[]) => {
  served.set("/feed.xml", {
    type: "application/atom+xml",
    body: `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example Blog</title>
  <link href="${baseUrl}"/>
  ${entries.join("\n")}
</feed>`,
  });
};

/**
 * An entry that puts a rel="replies" link ahead of the article's own, which
 * htmlparser2 read as the entry's link before 12.
 */
const entryBehindReplies = (path: string, title: string) =>
  atomEntry(
    path,
    title,
    `<link href="${baseUrl}${path}/replies" rel="replies"/>`,
  );

/** Makes the feed list these items from now on. */
const feedLists = (...items: string[]) => {
  served.set("/feed.xml", {
    type: "application/rss+xml",
    body: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Example News</title>
    <link>${baseUrl}</link>
    <description>News by example</description>
    ${items.join("\n")}
  </channel>
</rss>`,
  });
};

// What the model answers.

const lead = (language = "en", text = "Generated lead.") => ({
  language,
  lead: text,
});

const decision = (excludeArticle: boolean, exclusionReason: string) => ({
  ...lead(),
  exclusionReason,
  excludeArticle,
});

/** Has the Leads written by a model that gives these answers in turn. */
const writing = (...answers: unknown[]) => {
  const model = answering(...answers);
  substituteLanguageModel(model);
  return model;
};

/**
 * Has the Lead written by a model that answers once `act` is through, which is
 * how a test does something while the Lead is being written.
 */
const writingAfter = (act: () => Promise<unknown>, object: unknown) => {
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      await act();
      return answer(JSON.stringify(object));
    },
  });
  substituteLanguageModel(model);
  return model;
};

const failingToWrite = (message: string) =>
  substituteLanguageModel(
    new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error(message);
      },
    }),
  );

let userId: string;
let feedId: number;

beforeEach(async () => {
  served = new Map();
  requested = [];
  midway = undefined;
  feedLists();
  userId = (await createUser()).id;
  feedId = (await createFeed({ userId, link: `${baseUrl}/feed.xml` })).id;
});

afterEach(() => {
  substituteLanguageModel(undefined);
  vi.restoreAllMocks();
});

/**
 * Makes the database refuse a write until the test is over, as it would on a
 * write error: `write` names the statement and its table, `when` the rows
 * refused.
 */
const databaseRefuses = (write: string, when: string) =>
  prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_write BEFORE ${write} WHEN ${when}
     BEGIN SELECT RAISE(ABORT, 'refused by the test'); END`,
  );

const databaseAcceptsEveryWrite = () =>
  prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS refuse_write`);

// Before each test too: a run killed midway leaves its trigger in the
// worker's database file.
beforeEach(databaseAcceptsEveryWrite);
afterEach(databaseAcceptsEveryWrite);

const queuedArticleIds = async () =>
  (
    await prisma.job.findMany({
      where: { kind: "PROCESS_ARTICLE", status: "PENDING" },
      orderBy: { id: "asc" },
    })
  ).map((job) => job.targetId);

/**
 * Ingests each article the queue holds and takes its job off the queue, as the
 * worker does. Resolves to what each ingest resolved to.
 */
const ingestQueuedArticles = async () => {
  const readers: (string | null)[] = [];
  for (const articleId of await queuedArticleIds()) {
    readers.push(await ingestArticle(articleId));
    await prisma.job.deleteMany({
      where: { kind: "PROCESS_ARTICLE", targetId: articleId },
    });
  }
  return readers;
};

/** An article of the feed whose Source is published at the path. */
const listedArticle = async (path: string, title = "Listed") => {
  publish(path, title, `${title} in full.`);
  return createArticle({ userId, feedId, title, link: `${baseUrl}${path}` });
};

const stored = (articleId: number) =>
  prisma.article.findUniqueOrThrow({
    where: { id: articleId },
    include: { lead: true, scrape: true },
  });

const storedByTitle = (title: string) =>
  prisma.article.findFirstOrThrow({
    where: { feedId, title },
    include: { lead: true, scrape: true },
  });

const lastFetched = async (id = feedId) =>
  (await prisma.feed.findUniqueOrThrow({ where: { id } })).lastFetched;

const found = (...terms: string[]) =>
  searchIndex
    .searchDocuments(userId, terms, { sort: "relevance", limit: 10 })
    .map((hit) => hit.articleId);

describe("Ingest", () => {
  it("follows a feed from its XML to articles with Article Text, Lead and filter decision, found by search", async () => {
    await createFeedFilter({ feedId, kind: "INTEREST", text: "databases" });
    publish("/planner", "Planner", "The query planner learned to reorder.");
    publish("/vacuum", "Vacuum", "Autovacuum now runs in parallel.");
    publish("/series-b", "Funding", "The startup raised a Series B.");
    feedLists(
      item("/planner", "Planner", "<dc:creator>Jane Doe</dc:creator>"),
      item("/vacuum", "Vacuum"),
      item("/series-b", "Funding"),
    );
    // Writes each Lead from the article it is shown, and excludes the one
    // about a funding round.
    substituteLanguageModel(
      new MockLanguageModelV4({
        doGenerate: async (call) => {
          const prompt = promptOf(call);
          const title = /<title>(.*)<\/title>/.exec(prompt)?.[1];
          const funding = prompt.includes("raised a Series B");
          return answer(
            JSON.stringify({
              language: "en",
              lead: `Gist of ${title}.`,
              exclusionReason: funding
                ? "A funding round, not databases."
                : "About databases.",
              excludeArticle: funding,
            }),
          );
        },
      }),
    );

    expect(await ingestFeed(feedId)).toBe(userId);
    expect(await ingestQueuedArticles()).toEqual([userId, userId, userId]);

    const planner = await storedByTitle("Planner");
    expect(planner).toMatchObject({
      link: `${baseUrl}/planner`,
      author: "Jane Doe",
      language: "en",
      status: "UNREAD",
      filterReason: null,
      lead: { text: "Gist of Planner." },
    });
    expect(planner.scrape?.textContent).toContain(
      "The query planner learned to reorder.",
    );

    const vacuum = await storedByTitle("Vacuum");
    expect(vacuum).toMatchObject({
      language: "en",
      status: "UNREAD",
      lead: { text: "Gist of Vacuum." },
    });
    expect(vacuum.scrape?.textContent).toContain(
      "Autovacuum now runs in parallel.",
    );

    const funding = await storedByTitle("Funding");
    expect(funding).toMatchObject({
      language: "en",
      status: "FILTERED",
      filterReason: "A funding round, not databases.",
      lead: { text: "Gist of Funding." },
    });
    expect(funding.scrape?.textContent).toContain(
      "The startup raised a Series B.",
    );

    // By Article Text, by Lead and by title.
    expect(found("reorder")).toEqual([planner.id]);
    expect(found("Autovacuum")).toEqual([vacuum.id]);
    expect(found("startup")).toEqual([funding.id]);
    expect(found("Gist").sort()).toEqual(
      [planner.id, vacuum.id, funding.id].sort(),
    );
    expect(found("Funding")).toEqual([funding.id]);
  });
});

describe("ingestFeed", () => {
  it("stores the articles the feed lists, queues each and stamps the fetch", async () => {
    feedLists(item("/first", "First"), item("/second", "Second"));

    expect(await ingestFeed(feedId)).toBe(userId);

    const first = await storedByTitle("First");
    const second = await storedByTitle("Second");
    expect(first).toMatchObject({
      userId,
      link: `${baseUrl}/first`,
      status: "UNREAD",
    });
    expect(await queuedArticleIds()).toEqual([first.id, second.id]);
    expect((await lastFetched()).getTime()).toBeGreaterThan(0);
  });

  it("does not ingest an article it already knows a second time", async () => {
    publish("/first", "First", "First in full.");
    publish("/second", "Second", "Second in full.");
    feedLists(item("/first", "First"));
    const model = writing(lead(), lead());
    await ingestFeed(feedId);
    await ingestQueuedArticles();

    feedLists(item("/first", "First"), item("/second", "Second"));
    await ingestFeed(feedId);

    const second = await storedByTitle("Second");
    expect(await queuedArticleIds()).toEqual([second.id]);
    await ingestQueuedArticles();
    expect(await prisma.article.count({ where: { feedId } })).toBe(2);
    expect(requested.filter((path) => path === "/first")).toHaveLength(1);
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it("moves an article stored under the link its entry was read by before, keeping its triage", async () => {
    atomFeedLists(entryBehindReplies("/first", "First"));
    const stored = await createArticle({
      userId,
      feedId,
      title: "First",
      link: `${baseUrl}/first/replies`,
      status: "DISMISSED",
    });

    expect(await ingestFeed(feedId)).toBe(userId);

    expect(await prisma.article.count({ where: { feedId } })).toBe(1);
    expect(await storedByTitle("First")).toMatchObject({
      id: stored.id,
      link: `${baseUrl}/first`,
      status: "DISMISSED",
    });
    expect(await queuedArticleIds()).toEqual([]);
  });

  it("stores the entry once when nothing is held under its former link", async () => {
    atomFeedLists(entryBehindReplies("/first", "First"));

    await ingestFeed(feedId);

    const first = await storedByTitle("First");
    expect(first.link).toBe(`${baseUrl}/first`);
    expect(await prisma.article.count({ where: { feedId } })).toBe(1);
    expect(await queuedArticleIds()).toEqual([first.id]);
  });

  it("leaves an article alone when an entry only points another relation at it", async () => {
    const related = await createArticle({
      userId,
      feedId,
      title: "Related",
      link: `${baseUrl}/related`,
      status: "DISMISSED",
    });
    atomFeedLists(
      atomEntry(
        "/follow-up",
        "Follow-up",
        `<link href="${baseUrl}/related" rel="related"/>`,
      ),
    );

    await ingestFeed(feedId);

    expect(await storedByTitle("Related")).toMatchObject({
      id: related.id,
      link: `${baseUrl}/related`,
      status: "DISMISSED",
    });
    const followUp = await storedByTitle("Follow-up");
    expect(followUp.link).toBe(`${baseUrl}/follow-up`);
    expect(await queuedArticleIds()).toEqual([followUp.id]);
  });

  it("moves an article stored under a former link carrying stray whitespace", async () => {
    const stored = await createArticle({
      userId,
      feedId,
      title: "First",
      link: ` ${baseUrl}/first/replies `,
      starred: true,
    });
    atomFeedLists(
      atomEntry(
        "/first",
        "First",
        `<link href=" ${baseUrl}/first/replies " rel="replies"/>`,
      ),
    );

    await ingestFeed(feedId);

    expect(await prisma.article.count({ where: { feedId } })).toBe(1);
    expect(await storedByTitle("First")).toMatchObject({
      id: stored.id,
      link: `${baseUrl}/first`,
    });
  });

  it("moves an article stored under a former link nested in the entry", async () => {
    const stored = await createArticle({
      userId,
      feedId,
      title: "First",
      link: `${baseUrl}/source`,
      status: "READ_LATER",
    });
    atomFeedLists(
      atomEntry(
        "/first",
        "First",
        `<source><link href="${baseUrl}/source"/></source>`,
      ),
    );

    await ingestFeed(feedId);

    expect(await prisma.article.count({ where: { feedId } })).toBe(1);
    expect(await storedByTitle("First")).toMatchObject({
      id: stored.id,
      link: `${baseUrl}/first`,
    });
  });

  it("brings the comments link and byline of an article it knows up to date", async () => {
    feedLists(item("/first", "First"));
    await ingestFeed(feedId);

    feedLists(
      item(
        "/first",
        "First",
        `<comments>${baseUrl}/first#comments</comments>
         <dc:creator>Jane Doe</dc:creator>`,
      ),
    );
    await ingestFeed(feedId);

    expect(await storedByTitle("First")).toMatchObject({
      commentsLink: `${baseUrl}/first#comments`,
      author: "Jane Doe",
    });
    expect(await prisma.article.count({ where: { feedId } })).toBe(1);
  });

  it("resolves to null for a feed that no longer exists, without reading anything", async () => {
    expect(await ingestFeed(999_999)).toBeNull();

    expect(requested).toEqual([]);
  });

  it("fails and keeps the last fetch time when the feed can't be reached", async () => {
    const unreachable = await createFeed({
      userId,
      link: `${baseUrl}/unreachable.xml`,
    });

    await expect(ingestFeed(unreachable.id)).rejects.toThrow();

    expect((await lastFetched(unreachable.id)).getTime()).toBe(0);
  });

  it("fails and keeps the last fetch time when the link serves no feed", async () => {
    served.set("/feed.xml", { type: "text/html", body: "<p>Not a feed</p>" });

    await expect(ingestFeed(feedId)).rejects.toThrow("Unable to parse feed.");

    expect((await lastFetched()).getTime()).toBe(0);
  });

  it("logs an article that can't be stored with its feed and link, stores the others and takes it in at the next refresh", async () => {
    await databaseRefuses(`INSERT ON "Article"`, `NEW.title = 'Refused'`);
    feedLists(item("/refused", "Refused"), item("/stored", "Stored"));

    expect(await ingestFeed(feedId)).toBe(userId);

    const kept = await storedByTitle("Stored");
    expect(await prisma.article.count({ where: { feedId } })).toBe(1);
    expect(await queuedArticleIds()).toEqual([kept.id]);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      {
        err: expect.any(Error),
        feed: { id: feedId, title: "Test Feed", link: `${baseUrl}/feed.xml` },
        article: { title: "Refused", link: `${baseUrl}/refused` },
      },
      "Failed to store article.",
    );

    await databaseAcceptsEveryWrite();
    await ingestFeed(feedId);

    const refused = await storedByTitle("Refused");
    expect(await queuedArticleIds()).toEqual([kept.id, refused.id]);
  });
});

describe("ingestArticle", () => {
  it("writes the Lead from the title and the Article Text, for the Reader", async () => {
    const article = await listedArticle("/strncpy", "Kernel removes strncpy");
    const model = writing(lead("de", "Ein Lead."));

    expect(await ingestArticle(article.id)).toBe(userId);

    const prompt = promptOf(model.doGenerateCalls[0]);
    expect(prompt).toContain("<title>Kernel removes strncpy</title>");
    expect(prompt).toContain("Kernel removes strncpy in full.");
    expect(await stored(article.id)).toMatchObject({
      language: "de",
      lead: { text: "Ein Lead." },
    });
    expect(
      await prisma.tokenUsage.findFirstOrThrow({ where: { userId } }),
    ).toMatchObject({ inputTokens: 10, outputTokens: 5 });
  });

  it("writes the Lead from the title alone when the Source can't be scraped on the last attempt", async () => {
    const article = await createArticle({
      userId,
      feedId,
      title: "Paywalled",
      description: "A teaser about tariffs.",
      link: `${baseUrl}/gone`,
    });
    const model = writing(lead());

    expect(await ingestArticle(article.id, { isLastAttempt: true })).toBe(
      userId,
    );

    expect(promptOf(model.doGenerateCalls[0])).toContain(
      "<title>Paywalled</title>\n<content>\n\n</content>",
    );
    expect(await stored(article.id)).toMatchObject({
      scrape: null,
      lead: { text: "Generated lead." },
    });
    expect(found("tariffs")).toEqual([article.id]);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      {
        err: expect.any(Error),
        article: { id: article.id, title: "Paywalled", link: article.link },
      },
      "Failed to scrape article.",
    );
  });

  it("fails without writing a Lead when the Source can't be scraped but attempts remain", async () => {
    await createFeedFilter({ feedId, kind: "INTEREST", text: "databases" });
    const article = await createArticle({
      userId,
      feedId,
      link: `${baseUrl}/gone`,
    });
    const model = writing(decision(true, "Off topic."));

    await expect(ingestArticle(article.id)).rejects.toThrow("status code 404");

    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await stored(article.id)).toMatchObject({
      status: "UNREAD",
      scrape: null,
      lead: null,
    });
  });

  it("writes the Lead from the title at once when the Source is in a denied network", async () => {
    // An address no other test connects to: the guard checks new connections,
    // and one kept alive from an earlier scrape would be reused unchecked.
    const article = await createArticle({
      userId,
      feedId,
      title: "Internal",
      link: `${baseUrl.replace("127.0.0.1", "127.0.0.2")}/internal`,
    });
    const model = writing(lead());
    vi.stubEnv("FETCH_DENIED_NETWORKS", "127.0.0.2");

    try {
      expect(await ingestArticle(article.id)).toBe(userId);
    } finally {
      vi.unstubAllEnvs();
    }

    expect(requested).toEqual([]);
    expect(promptOf(model.doGenerateCalls[0])).toContain(
      "<title>Internal</title>\n<content>\n\n</content>",
    );
    expect(await stored(article.id)).toMatchObject({
      scrape: null,
      lead: { text: "Generated lead." },
    });
  });

  it("fails when the Lead can't be written, and does not scrape again when it runs again", async () => {
    const article = await listedArticle("/retried");
    failingToWrite("rate limited");

    await expect(ingestArticle(article.id)).rejects.toThrow("rate limited");

    expect(await stored(article.id)).toMatchObject({
      status: "UNREAD",
      lead: null,
    });
    expect(found("Listed")).toEqual([]);

    const model = writing(lead());
    expect(await ingestArticle(article.id)).toBe(userId);

    expect(requested).toEqual(["/retried"]);
    expect(promptOf(model.doGenerateCalls[0])).toContain("Listed in full.");
    expect(await stored(article.id)).toMatchObject({
      lead: { text: "Generated lead." },
    });
    expect(found("Listed")).toEqual([article.id]);
  });

  it("stores no language when the model could not establish one", async () => {
    const article = await listedArticle("/undetermined");
    writing(lead("und"));

    await ingestArticle(article.id);

    expect(await stored(article.id)).toMatchObject({
      language: null,
      lead: { text: "Generated lead." },
    });
  });

  it("replaces the Lead and its language when it runs again", async () => {
    const article = await listedArticle("/twice");
    writing(lead(), lead("fr", "Un nouveau lead."));
    await ingestArticle(article.id);

    await ingestArticle(article.id);

    expect(await stored(article.id)).toMatchObject({
      language: "fr",
      lead: { text: "Un nouveau lead." },
    });
    expect(found("nouveau")).toEqual([article.id]);
  });

  it("resolves to null for an article that no longer exists, without scraping or writing", async () => {
    const model = writing(lead());

    expect(await ingestArticle(999_999)).toBeNull();

    expect(requested).toEqual([]);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("writes no Lead for an article deleted while its Source was scraped", async () => {
    const article = await listedArticle("/deleted");
    midway = {
      path: "/deleted",
      act: () => prisma.article.delete({ where: { id: article.id } }),
    };
    const model = writing(lead());

    expect(await ingestArticle(article.id)).toBeNull();

    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await prisma.articleScrape.count()).toBe(0);
    expect(searchIndex.indexedArticleIds()).toEqual([]);
  });

  it("stores nothing for an article deleted while its Lead was being written", async () => {
    await createFeedFilter({ feedId, kind: "INTEREST", text: "databases" });
    const article = await listedArticle("/deleted");
    writingAfter(
      () => prisma.article.delete({ where: { id: article.id } }),
      decision(true, "Off topic."),
    );

    expect(await ingestArticle(article.id)).toBeNull();

    expect(await prisma.article.count()).toBe(0);
    expect(await prisma.articleLead.count()).toBe(0);
    expect(searchIndex.indexedArticleIds()).toEqual([]);
  });

  it("fails when the Lead can't be stored for another reason than the article being deleted", async () => {
    const article = await listedArticle("/unstored");
    writing(lead());
    await databaseRefuses(`INSERT ON "ArticleLead"`, "TRUE");

    await expect(ingestArticle(article.id)).rejects.toThrow();

    expect(await stored(article.id)).toMatchObject({ lead: null });
    expect(searchIndex.indexedArticleIds()).toEqual([]);
  });

  it("succeeds when the search index fails, so that no second Lead is written", async () => {
    const article = await listedArticle("/unindexed");
    const model = writing(lead());
    vi.spyOn(searchIndex, "upsertDocuments").mockImplementationOnce(() => {
      throw new Error("disk I/O error");
    });

    await expect(ingestArticle(article.id)).resolves.toBe(userId);

    expect(model.doGenerateCalls).toHaveLength(1);
    expect(await stored(article.id)).toMatchObject({
      lead: { text: "Generated lead." },
    });
    expect(searchIndex.indexedArticleIds()).toEqual([]);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      { err: expect.any(Error), article: { id: article.id } },
      "Failed to index article for search.",
    );
  });
});

describe("an article whose scrape fails, in the job queue", () => {
  const worker = createWorker(handlers, { pollIntervalMs: 60 * 60_000 });
  afterEach(() => worker.stop());

  const jobOf = (articleId: number) =>
    prisma.job.findUnique({
      where: {
        kind_targetId: { kind: "PROCESS_ARTICLE", targetId: articleId },
      },
    });

  /** Waits for the job's nth failure and checks when it is due again. */
  const failsAttempt = async (articleId: number, attempt: number) => {
    await vi.waitFor(async () =>
      expect(await jobOf(articleId)).toMatchObject({
        status: "PENDING",
        attempts: attempt,
        lastError: expect.stringContaining("status code 404"),
      }),
    );
    const { runAfter } = (await jobOf(articleId))!;
    const delay = runAfter.getTime() - Date.now();
    expect(delay).toBeLessThanOrEqual(backoffMs(attempt));
    expect(delay).toBeGreaterThan(backoffMs(attempt) - 10_000);
  };

  /** Runs the waiting job now, as if its backoff had passed. */
  const passBackoff = async (articleId: number) => {
    await prisma.job.updateMany({
      where: { targetId: articleId },
      data: { runAfter: new Date() },
    });
    worker.wake();
  };

  const isDone = (articleId: number) =>
    vi.waitFor(async () => expect(await jobOf(articleId)).toBeNull());

  it("gets its Article Text and one Lead written from it when a retry succeeds", async () => {
    feedLists(item("/flaky", "Flaky"));
    const model = writing(lead());
    await ingestFeed(feedId);
    const { id } = await storedByTitle("Flaky");

    await worker.start();
    await failsAttempt(id, 1);
    expect(model.doGenerateCalls).toHaveLength(0);

    // The sweep for missing Leads leaves the waiting job as it is.
    await enqueueMissingLeads();
    await failsAttempt(id, 1);

    publish("/flaky", "Flaky", "Flaky in full.");
    await passBackoff(id);
    await isDone(id);

    const article = await stored(id);
    expect(article.scrape?.textContent).toContain("Flaky in full.");
    expect(article.lead?.text).toBe("Generated lead.");
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(promptOf(model.doGenerateCalls[0])).toContain("Flaky in full.");
  });

  it("gets its Lead and filter decision from the title after the last attempt, and is not queued again", async () => {
    await createFeedFilter({ feedId, kind: "INTEREST", text: "databases" });
    feedLists(item("/gone", "Gone"));
    const model = writing(decision(true, "Off topic."));
    await ingestFeed(feedId);
    const { id } = await storedByTitle("Gone");

    await worker.start();
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      await failsAttempt(id, attempt);
      expect(model.doGenerateCalls).toHaveLength(0);
      expect(await stored(id)).toMatchObject({ status: "UNREAD", lead: null });
      await passBackoff(id);
    }
    await isDone(id);

    expect(requested.filter((path) => path === "/gone")).toHaveLength(
      MAX_ATTEMPTS,
    );
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(promptOf(model.doGenerateCalls[0])).toContain(
      "<title>Gone</title>\n<content>\n\n</content>",
    );
    expect(await stored(id)).toMatchObject({
      status: "FILTERED",
      filterReason: "Off topic.",
      scrape: null,
      lead: { text: "Generated lead." },
    });

    await enqueueMissingLeads();
    await ingestFeed(feedId);
    expect(await jobOf(id)).toBeNull();
  });
});

describe("the filter decision at Ingest", () => {
  const filteredBy = (kind: "INTEREST" | "DISINTEREST", text: string) =>
    createFeedFilter({ feedId, kind, text });

  it("leaves the article Unread when the feed has no filter", async () => {
    const article = await listedArticle("/unfiltered");
    writing(lead());

    await ingestArticle(article.id);

    expect(await stored(article.id)).toMatchObject({
      status: "UNREAD",
      filterReason: null,
    });
  });

  it("shows the model the feed's two keyword lists, each as what it is", async () => {
    await filteredBy("INTEREST", "databases");
    await filteredBy("DISINTEREST", "funding rounds");
    const article = await listedArticle("/planner");
    const model = writing(decision(false, "About query planners."));

    await ingestArticle(article.id);

    const prompt = promptOf(model.doGenerateCalls[0]);
    const list = (name: string) =>
      prompt.slice(prompt.indexOf(`<${name}>`), prompt.indexOf(`</${name}>`));
    expect(list("reader_interests")).toContain("- databases");
    expect(list("reader_interests")).not.toContain("- funding rounds");
    expect(list("reader_disinterests")).toContain("- funding rounds");
    expect(list("reader_disinterests")).not.toContain("- databases");
  });

  it("files an article the model excludes as Filtered, with the model's reason", async () => {
    await filteredBy("INTEREST", "databases");
    const longAgo = new Date("2020-01-01T00:00:00.000Z");
    const article = await createArticle({
      userId,
      feedId,
      link: `${baseUrl}/gone`,
      statusChangedAt: longAgo,
    });
    writing(decision(true, "This is a funding round announcement."));

    await ingestArticle(article.id, { isLastAttempt: true });

    const filtered = await stored(article.id);
    expect(filtered).toMatchObject({
      status: "FILTERED",
      filterReason: "This is a funding round announcement.",
      lead: { text: "Generated lead." },
    });
    expect(filtered.statusChangedAt.getTime()).toBeGreaterThan(
      longAgo.getTime(),
    );
  });

  it("files an exclusion that came without a reason under the feed's keywords", async () => {
    await filteredBy("INTEREST", "databases");
    const article = await listedArticle("/unreasoned");
    writing(decision(true, " "));

    await ingestArticle(article.id);

    expect(await stored(article.id)).toMatchObject({
      status: "FILTERED",
      filterReason: FEED_FILTER_REASON,
    });
  });

  it("files the decision before it stores the Lead, so the inbox never shows the Lead of an article it is about to drop", async () => {
    await filteredBy("INTEREST", "databases");
    const article = await listedArticle("/excluded");
    writing(decision(true, "Off topic."));
    await databaseRefuses(
      `INSERT ON "ArticleLead"`,
      `(SELECT status FROM "Article" WHERE id = NEW.articleId) = 'UNREAD'`,
    );

    expect(await ingestArticle(article.id)).toBe(userId);

    expect(await stored(article.id)).toMatchObject({
      status: "FILTERED",
      lead: { text: "Generated lead." },
    });
  });

  it("leaves an article the model keeps Unread", async () => {
    await filteredBy("DISINTEREST", "KDE");
    const article = await listedArticle("/framework");
    writing(decision(false, "The article is about Framework laptops."));

    await ingestArticle(article.id);

    expect(await stored(article.id)).toMatchObject({
      status: "UNREAD",
      filterReason: null,
    });
  });

  it("leaves an article the Reader saved before its Lead was written", async () => {
    await filteredBy("INTEREST", "databases");
    const article = await createArticle({
      userId,
      feedId,
      link: `${baseUrl}/gone`,
      status: "READ_LATER",
    });
    writing(decision(true, "This is a funding round announcement."));

    await ingestArticle(article.id, { isLastAttempt: true });

    expect(await stored(article.id)).toMatchObject({
      status: "READ_LATER",
      filterReason: null,
      lead: { text: "Generated lead." },
    });
  });

  it("keeps the Reader's dismissal made while the Lead was being written", async () => {
    await filteredBy("INTEREST", "databases");
    const article = await listedArticle("/dismissed");
    writingAfter(
      () => changeOneArticleStatus(userId, article.id, { status: "DISMISSED" }),
      decision(true, "Off topic."),
    );

    expect(await ingestArticle(article.id)).toBe(userId);

    expect(await stored(article.id)).toMatchObject({
      status: "DISMISSED",
      filterReason: null,
      lead: { text: "Generated lead." },
    });
  });
});
