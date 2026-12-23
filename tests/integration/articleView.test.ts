// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createArticle,
  createCategory,
  createFeed,
  createUser,
} from "../helpers/factories";
import { serverRendered } from "../helpers/serverComponents";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() })),
}));

import ArticleView from "@/app/feed/article-view";
import type { ArticleStatus } from "@/generated/prisma/client";
import { auth } from "@/lib/auth";
import type { ArticleScope } from "@/lib/repository/articleRepository";

let userId: string;
let feedId: number;
let categoryId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);

  categoryId = (await createCategory({ userId })).id;
  feedId = (
    await createFeed({ userId, title: "Ars", feedCategoryId: categoryId })
  ).id;
});

afterEach(cleanup);

/** An article of the feed the scopes below all cover. */
const article = (title: string, status: ArticleStatus, day = 1) =>
  createArticle({
    userId,
    feedId,
    title,
    status,
    publicationDate: new Date(Date.UTC(2026, 8, day)),
  });

const inbox = async (scope?: ArticleScope) =>
  serverRendered(await ArticleView({ view: "inbox", scope }));

/** The article view's headings and the titles of its articles, top down. */
const outline = () =>
  screen.getAllByRole("heading").map((heading) => heading.textContent);

/** The line below a heading that counts its articles, if it has one. */
const countUnder = (name: string) =>
  screen.getByRole("heading", { level: 3, name }).nextElementSibling
    ?.textContent;

/** An inbox list, by what narrows it to the feed above. */
type Inbox = [name: string, scope: () => ArticleScope | undefined];

const allFeeds: Inbox = ["All Feeds", () => undefined];
const aFeed: Inbox = ["a feed", () => ({ feedId })];
const aCategory: Inbox = ["a category", () => ({ categoryId })];

describe.each([allFeeds, aFeed, aCategory])("the inbox of %s", (_, scope) => {
  it("lists only unread articles under Unread, newest first", async () => {
    await article("Older", "UNREAD", 1);
    await article("Newer", "UNREAD", 2);

    render(await inbox(scope()));

    expect(outline()).toEqual(["Unread", "Newer", "Older"]);
    expect(countUnder("Unread")).toBe("2 articles");
    expect(screen.queryByText("All caught up!")).not.toBeInTheDocument();
  });

  it("puts only Read Later articles below the empty state for nothing unread", async () => {
    await article("Saved", "READ_LATER");

    render(await inbox(scope()));

    expect(outline()).toEqual(["Unread", "Read Later", "Saved"]);
    expect(countUnder("Unread")).toBeUndefined();
    expect(countUnder("Read Later")).toBe("1 article");
    expect(
      screen
        .getByText("All caught up!")
        .compareDocumentPosition(
          screen.getByRole("heading", { name: "Read Later" }),
        ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("lists the unread articles, then the Read Later ones, longest waiting first", async () => {
    await article("Saved lately", "READ_LATER", 4);
    await article("Unread", "UNREAD", 3);
    await article("Saved long ago", "READ_LATER", 2);

    render(await inbox(scope()));

    expect(outline()).toEqual([
      "Unread",
      "Unread",
      "Read Later",
      "Saved long ago",
      "Saved lately",
    ]);
    expect(countUnder("Unread")).toBe("1 article");
    expect(countUnder("Read Later")).toBe("2 articles");
    expect(screen.queryByText("All caught up!")).not.toBeInTheDocument();
  });

  it("shows the empty state alone when no article is waiting", async () => {
    await article("Done with", "DISMISSED");
    await article("Kept out", "FILTERED");

    render(await inbox(scope()));

    expect(outline()).toEqual(["Unread"]);
    expect(countUnder("Unread")).toBeUndefined();
    expect(screen.getByText("All caught up!")).toBeInTheDocument();
  });
});

describe("the empty state for nothing unread", () => {
  it.each([allFeeds, aCategory])(
    "points to the Read Later articles below it in the inbox of %s",
    async (_, scope) => {
      await article("Saved", "READ_LATER");

      const { rerender } = render(await inbox(scope()));

      expect(
        screen.getByText("The article you saved for later is waiting below."),
      ).toBeInTheDocument();

      await article("Saved too", "READ_LATER");
      rerender(await inbox(scope()));

      expect(
        screen.getByText(
          "The 2 articles you saved for later are waiting below.",
        ),
      ).toBeInTheDocument();
    },
  );

  it("names the feed and points to the unread articles of other feeds", async () => {
    const other = await createFeed({ userId });
    await createArticle({ userId, feedId: other.id });

    render(await inbox({ feedId }));

    expect(
      screen.getByText(/You've gone through all Ars articles\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText("You have 1 article waiting in your other feeds."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to All Feeds" }),
    ).toHaveAttribute("href", "/feed");
  });

  it("points nowhere from a feed when no other feed has unread articles", async () => {
    render(await inbox({ feedId }));

    expect(
      screen.queryByRole("link", { name: "Go to All Feeds" }),
    ).not.toBeInTheDocument();
  });
});

describe("narrowing", () => {
  it.each([aFeed, aCategory])(
    "leaves other feeds' articles out of the inbox of %s",
    async (_, scope) => {
      const other = await createFeed({ userId });
      await createArticle({ userId, feedId: other.id, title: "Elsewhere" });
      await article("Here", "UNREAD");

      render(await inbox(scope()));

      expect(outline()).toEqual(["Unread", "Here"]);
      expect(countUnder("Unread")).toBe("1 article");
    },
  );
});

describe("the list on screen", () => {
  it("holds back an article that arrives in it", async () => {
    await article("First", "UNREAD", 1);
    const { rerender } = render(await inbox({ feedId }));

    await article("Arrived", "UNREAD", 2);
    rerender(await inbox({ feedId }));

    expect(outline()).toEqual(["Unread", "First"]);
    expect(
      screen.getByRole("button", { name: "Show 1 new article" }),
    ).toBeInTheDocument();
  });

  it("gives way to a new list, all its articles showing, when the scope changes", async () => {
    const other = await createFeed({ userId });
    await createArticle({ userId, feedId: other.id, title: "Elsewhere" });
    await article("First", "UNREAD");
    const { rerender } = render(await inbox({ feedId }));

    rerender(await inbox({ feedId: other.id }));

    expect(outline()).toEqual(["Unread", "Elsewhere"]);
    expect(
      screen.queryByRole("button", { name: /new article/ }),
    ).not.toBeInTheDocument();
  });
});
