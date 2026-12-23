import prisma from "@/lib/prismaClient";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { elements } from "../helpers/elements";
import { createArticle, createFeed, createUser } from "../helpers/factories";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import TextSummary from "@/app/feed/[feedId]/article/[articleId]/text-summary/page";
import Chat from "@/components/chat/chat";
import { auth } from "@/lib/auth";

const text = (node: ReactNode): string =>
  elements(node)
    .flatMap((element) => {
      const children = (element.props as { children?: ReactNode }).children;
      return [children].flat().filter((child) => typeof child === "string");
    })
    .join(" ");

let userId: string;
let feedId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  feedId = (await createFeed({ userId })).id;
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);
});

const open = async (articleId: number) =>
  TextSummary({
    params: Promise.resolve({
      feedId: String(feedId),
      articleId: String(articleId),
    }),
  });

describe("text summary page", () => {
  it("opens the chat on an article with article text", async () => {
    const article = await createArticle({ userId, feedId });
    await prisma.articleScrape.create({
      data: { articleId: article.id, textContent: "Full text.", author: "" },
    });

    const page = await open(article.id);

    const chat = elements(page).find((element) => element.type === Chat);
    expect(chat?.props).toMatchObject({ article: { id: article.id } });
    expect(text(page)).not.toContain("Text summary unavailable");
  });

  it("does not find another reader's article", async () => {
    const other = await createUser();
    const theirFeed = await createFeed({ userId: other.id });
    const theirs = await createArticle({
      userId: other.id,
      feedId: theirFeed.id,
    });

    await expect(open(theirs.id)).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it("explains instead of opening a chat when there is no article text", async () => {
    const article = await createArticle({ userId, feedId });

    const page = await open(article.id);

    expect(elements(page).some((element) => element.type === Chat)).toBe(false);
    expect(text(page)).toContain("Text summary unavailable");
  });
});
