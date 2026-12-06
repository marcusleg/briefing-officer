import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  createCategory,
  createFeed,
  createUser,
} from "../helpers/factories";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import TriageMode from "@/app/feed/triage-mode/page";
import TriageCards from "@/app/feed/triage-mode/triage-cards";
import { auth } from "@/lib/auth";

/** Every element in a rendered tree, without rendering its components. */
const elements = (node: ReactNode): ReactElement[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return [node, ...elements(node.props.children)];
};

const open = async (searchParams: { feed?: string; category?: string }) =>
  TriageMode({ searchParams: Promise.resolve(searchParams) });

/** The titles the page hands to Triage Mode's cards, in order. */
const shown = async (searchParams: { feed?: string; category?: string }) => {
  const cards = elements(await open(searchParams)).find(
    (element) => element.type === TriageCards,
  ) as ReactElement<{ articles: { title: string }[] }>;
  return cards.props.articles.map((article) => article.title);
};

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

let userId: string;
let feedId: number;
let categoryId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);

  categoryId = (await createCategory({ userId })).id;
  feedId = (await createFeed({ userId, feedCategoryId: categoryId })).id;
  const otherFeedId = (await createFeed({ userId })).id;

  for (const [title, status, published, feed] of [
    ["old", "UNREAD", 1, feedId],
    ["new", "UNREAD", 3, feedId],
    ["saved", "READ_LATER", 2, feedId],
    ["dismissed", "DISMISSED", 4, feedId],
    ["other feed's", "UNREAD", 2, otherFeedId],
  ] as const) {
    await createArticle({
      userId,
      feedId: feed,
      title,
      status,
      publicationDate: day(published),
    });
  }
});

describe("Triage Mode page", () => {
  it("shows every unread article, newest first", async () => {
    expect(await shown({})).toEqual(["new", "other feed's", "old"]);
  });

  it("shows one feed's unread articles", async () => {
    expect(await shown({ feed: String(feedId) })).toEqual(["new", "old"]);
  });

  it("shows one category's unread articles", async () => {
    expect(await shown({ category: String(categoryId) })).toEqual([
      "new",
      "old",
    ]);
  });

  it.each([
    ["a feed that does not exist", () => ({ feed: "999999" })],
    ["a malformed feed id", () => ({ feed: "1abc" })],
    ["a category that does not exist", () => ({ category: "999999" })],
  ])("is not found for %s", async (_, searchParams) => {
    await expect(open(searchParams())).rejects.toThrow();
  });

  it("is not found for another reader's feed", async () => {
    const theirs = await createFeed({ userId: (await createUser()).id });

    await expect(open({ feed: String(theirs.id) })).rejects.toThrow();
  });
});
