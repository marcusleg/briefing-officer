import { FeedFilterKind } from "@/generated/prisma/client";
import { generateAiLead } from "@/lib/ai/services/leadService";
import { substituteLanguageModel } from "@/lib/ai/writer";
import prisma from "@/lib/prismaClient";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createArticle,
  createFeed,
  createFeedFilter,
  createUser,
} from "../helpers/factories";
import { answer, answering, promptOf } from "../helpers/languageModel";

const writing = (...objects: unknown[]) => {
  const model = answering(...objects);
  substituteLanguageModel(model);
  return model;
};

const lead = (language = "en", text = "Generated lead.") => ({
  language,
  lead: text,
});

const verdict = (excludeArticle: boolean, exclusionReason: string) => ({
  ...lead(),
  exclusionReason,
  excludeArticle,
});

let userId: string;
let feedId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  feedId = (await createFeed({ userId })).id;
});

afterEach(() => {
  substituteLanguageModel(undefined);
});

const feedWithFilter = async (kind: FeedFilterKind, text: string) => {
  const feed = await createFeed({ userId });
  await createFeedFilter({ feedId: feed.id, kind, text });
  return feed.id;
};

const stored = (articleId: number) =>
  prisma.article.findUniqueOrThrow({
    where: { id: articleId },
    include: { lead: true },
  });

describe("generateAiLead", () => {
  it("stores the lead and its language and records the reader's tokens", async () => {
    const article = await createArticle({ userId, feedId });
    writing(lead("de", "Ein Lead."));

    expect(await generateAiLead(article.id)).toBe("Ein Lead.");

    const { lead: storedLead, language } = await stored(article.id);
    expect(storedLead?.text).toBe("Ein Lead.");
    expect(language).toBe("de");
    expect(
      await prisma.tokenUsage.findFirstOrThrow({ where: { userId } }),
    ).toMatchObject({ inputTokens: 10, outputTokens: 5 });
  });

  it("writes from the article's title and scraped text", async () => {
    const article = await createArticle({
      userId,
      feedId,
      title: "Kernel 7.2 removes strncpy",
    });
    await prisma.articleScrape.create({
      data: {
        articleId: article.id,
        author: "",
        textContent: "The scraped article text.",
      },
    });
    const model = writing(lead());

    await generateAiLead(article.id);

    const prompt = promptOf(model.doGenerateCalls[0]);
    expect(prompt).toContain("Kernel 7.2 removes strncpy");
    expect(prompt).toContain("The scraped article text.");
  });

  it("stores no language when the model could not establish one", async () => {
    const article = await createArticle({ userId, feedId });
    writing(lead("und"));

    await generateAiLead(article.id);

    const { language, lead: storedLead } = await stored(article.id);
    expect(language).toBeNull();
    expect(storedLead?.text).toBe("Generated lead.");
  });

  it("replaces an existing lead rather than failing", async () => {
    const article = await createArticle({ userId, feedId });
    writing(lead(), lead("fr", "Un nouveau lead."));
    await generateAiLead(article.id);

    await generateAiLead(article.id);

    const { lead: storedLead, language } = await stored(article.id);
    expect(storedLead?.text).toBe("Un nouveau lead.");
    expect(language).toBe("fr");
  });
});

describe("relevance filtering", () => {
  it("leaves the article unread when the feed has no filters", async () => {
    const article = await createArticle({ userId, feedId });
    writing(lead());

    await generateAiLead(article.id);

    const { status, filterReason } = await stored(article.id);
    expect(status).toBe("UNREAD");
    expect(filterReason).toBeNull();
  });

  it("passes the feed's interests and disinterests in their distinct roles", async () => {
    const filteredFeedId = await feedWithFilter("INTEREST", "databases");
    await createFeedFilter({
      feedId: filteredFeedId,
      kind: "DISINTEREST",
      text: "funding rounds",
    });
    const article = await createArticle({ userId, feedId: filteredFeedId });
    const model = writing(verdict(false, "About query planners."));

    await generateAiLead(article.id);

    const prompt = promptOf(model.doGenerateCalls[0]);
    const block = (name: string) =>
      prompt.slice(prompt.indexOf(`<${name}>`), prompt.indexOf(`</${name}>`));
    expect(block("reader_interests")).toContain("- databases");
    expect(block("reader_interests")).not.toContain("- funding rounds");
    expect(block("reader_disinterests")).toContain("- funding rounds");
    expect(block("reader_disinterests")).not.toContain("- databases");
  });

  it("filters the article with the model's reason when it is excluded", async () => {
    const filteredFeedId = await feedWithFilter("INTEREST", "databases");
    const longAgo = new Date("2020-01-01T00:00:00.000Z");
    const article = await createArticle({
      userId,
      feedId: filteredFeedId,
      statusChangedAt: longAgo,
    });
    writing(verdict(true, "This is a funding round announcement."));

    await generateAiLead(article.id);

    const { status, filterReason, statusChangedAt, lead } = await stored(
      article.id,
    );
    expect(status).toBe("FILTERED");
    expect(filterReason).toBe("This is a funding round announcement.");
    expect(statusChangedAt.getTime()).toBeGreaterThan(longAgo.getTime());
    expect(lead?.text).toBe("Generated lead.");
  });

  it("leaves the article unread when it is not excluded", async () => {
    const filteredFeedId = await feedWithFilter("DISINTEREST", "KDE");
    const article = await createArticle({ userId, feedId: filteredFeedId });
    writing(verdict(false, "The article is about Framework laptops."));

    await generateAiLead(article.id);

    const { status, filterReason } = await stored(article.id);
    expect(status).toBe("UNREAD");
    expect(filterReason).toBeNull();
  });

  it("leaves the article unread and without a lead when the model fails", async () => {
    const filteredFeedId = await feedWithFilter("INTEREST", "databases");
    const article = await createArticle({ userId, feedId: filteredFeedId });
    substituteLanguageModel(
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error("provider down");
        },
      }),
    );

    await expect(generateAiLead(article.id)).rejects.toThrow("provider down");

    const { status, lead } = await stored(article.id);
    expect(status).toBe("UNREAD");
    expect(lead).toBeNull();
  });

  it("does not reclassify an article the reader already moved out of the inbox", async () => {
    // A retried job can reach an article the reader already saved; a late
    // verdict must not flip it into FILTERED.
    const filteredFeedId = await feedWithFilter("INTEREST", "databases");
    const article = await createArticle({
      userId,
      feedId: filteredFeedId,
      status: "READ_LATER",
    });
    writing(verdict(true, "This is a funding round announcement."));

    await generateAiLead(article.id);

    const { status, filterReason } = await stored(article.id);
    expect(status).toBe("READ_LATER");
    expect(filterReason).toBeNull();
  });

  it("keeps the reader's dismissal made while the model was writing", async () => {
    const filteredFeedId = await feedWithFilter("INTEREST", "databases");
    const article = await createArticle({ userId, feedId: filteredFeedId });
    substituteLanguageModel(
      new MockLanguageModelV4({
        doGenerate: async () => {
          await prisma.article.update({
            where: { id: article.id },
            data: { status: "DISMISSED" },
          });
          return answer(JSON.stringify(verdict(true, "Off topic.")));
        },
      }),
    );

    await generateAiLead(article.id);

    const { status, filterReason, lead } = await stored(article.id);
    expect(status).toBe("DISMISSED");
    expect(filterReason).toBeNull();
    expect(lead?.text).toBe("Generated lead.");
  });

  it("files an exclusion that came without a reason under the feed's filters", async () => {
    const filteredFeedId = await feedWithFilter("INTEREST", "databases");
    const article = await createArticle({ userId, feedId: filteredFeedId });
    writing(verdict(true, " "));

    await generateAiLead(article.id);

    const { status, filterReason } = await stored(article.id);
    expect(status).toBe("FILTERED");
    expect(filterReason).toBe("Filtered against this feed's keywords.");
  });
});
