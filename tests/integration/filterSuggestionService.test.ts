import { substituteLanguageModel } from "@/lib/ai/writer";
import prisma from "@/lib/prismaClient";
import type { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  createFeed,
  createFeedFilter,
  createUser,
} from "../helpers/factories";
import { answering, promptOf } from "../helpers/languageModel";

vi.mock("@/lib/repository/userRepository", () => ({
  getUserId: vi.fn(),
}));

import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import { getUserId } from "@/lib/repository/userRepository";

let userId: string;
let feedId: number;
let model: MockLanguageModelV4;

beforeEach(async () => {
  userId = (await createUser()).id;
  vi.mocked(getUserId).mockResolvedValue(userId);
  feedId = (await createFeed({ userId })).id;
  model = answering({ suggestions: ["narrow", "medium", "broad"] });
  substituteLanguageModel(model);
});

afterEach(() => {
  substituteLanguageModel(undefined);
});

const prompt = () => promptOf(model.doGenerateCalls[0]);

describe("suggestFilterKeywords", () => {
  it("returns the three suggestions and records the reader's tokens", async () => {
    const article = await createArticle({ userId, feedId });

    expect(await suggestFilterKeywords(article.id)).toEqual([
      "narrow",
      "medium",
      "broad",
    ]);
    expect(
      await prisma.tokenUsage.findFirst({ where: { userId } }),
    ).toMatchObject({ inputTokens: 10, outputTokens: 5 });
  });

  it("writes from the stored lead when there is one", async () => {
    const article = await createArticle({
      userId,
      feedId,
      description: "The feed's description.",
    });
    await prisma.articleLead.create({
      data: { articleId: article.id, text: "The stored lead." },
    });

    await suggestFilterKeywords(article.id);

    expect(prompt()).toContain("The stored lead.");
    expect(prompt()).not.toContain("The feed's description.");
  });

  it("writes from the feed's description when there is no lead", async () => {
    const article = await createArticle({
      userId,
      feedId,
      description: "The feed's description.",
    });

    await suggestFilterKeywords(article.id);

    expect(prompt()).toContain("The feed's description.");
  });

  it("passes the feed's existing disinterests and interests in their distinct roles", async () => {
    const article = await createArticle({ userId, feedId });
    await createFeedFilter({
      feedId,
      kind: "DISINTEREST",
      text: "advertisements",
    });
    await createFeedFilter({ feedId, kind: "INTEREST", text: "kernel" });

    await suggestFilterKeywords(article.id);

    const text = prompt();
    const excludedBlock = text.slice(
      text.indexOf("<already_excluded>"),
      text.indexOf("</already_excluded>"),
    );
    const wantedBlock = text.slice(
      text.indexOf("<already_wanted>"),
      text.indexOf("</already_wanted>"),
    );

    expect(excludedBlock).toContain("- advertisements");
    expect(excludedBlock).not.toContain("- kernel");
    expect(wantedBlock).toContain("- kernel");
    expect(wantedBlock).not.toContain("- advertisements");
  });

  it("refuses an article that belongs to someone else", async () => {
    const other = await createUser();
    const otherFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: otherFeed.id,
    });

    await expect(suggestFilterKeywords(theirs.id)).rejects.toThrow();

    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await prisma.tokenUsage.count()).toBe(0);
  });
});
