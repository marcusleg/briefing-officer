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
  usePathname: vi.fn(() => "/feed"),
  useSearchParams: vi.fn(() => new URLSearchParams()),
  useRouter: vi.fn(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() })),
}));

import ArticleView from "@/app/feed/article-view";
import type { ArticleStatus } from "@/generated/prisma/client";
import { auth } from "@/lib/auth";
import type {
  ArticleScope,
  PageRequest,
} from "@/lib/repository/articleRepository";
import { indexArticle } from "@/lib/search/articleIndexing";
import type { ComponentProps } from "react";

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

const articleView = async (props: ComponentProps<typeof ArticleView>) =>
  serverRendered(await ArticleView(props));

const inbox = (scope?: ArticleScope) => articleView({ view: "inbox", scope });

/** The article view's headings and the titles of its articles, top down. */
const outline = () =>
  screen.getAllByRole("heading").map((heading) => heading.textContent);

/** The line below a heading that counts its articles, if it has one. */
const countUnder = (name: string, level = 3) =>
  screen.getByRole("heading", { level, name }).nextElementSibling?.textContent;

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

/** One article of each status, the later ones published later. */
const oneOfEach = async () => {
  await article("Unread one", "UNREAD", 1);
  await article("Saved one", "READ_LATER", 2);
  await article("Dismissed one", "DISMISSED", 3);
  await article("Filtered one", "FILTERED", 4);
};

describe("a view that heads its own page", () => {
  it.each([
    ["readLater", "Read Later", "Saved one"],
    ["history", "History", "Dismissed one"],
    ["filtered", "Filtered", "Filtered one"],
  ] as const)(
    "lists the articles of %s under its title and count",
    async (view, title, listed) => {
      await oneOfEach();

      render(await articleView({ view }));

      expect(outline()).toEqual([title, listed]);
      expect(countUnder(title, 2)).toBe("1 article");
    },
  );

  it("lists starred articles of any status, with no Read Later heading", async () => {
    for (const status of ["READ_LATER", "DISMISSED"] as const) {
      await createArticle({
        userId,
        feedId,
        title: "Kept",
        status,
        starred: true,
      });
    }

    render(await articleView({ view: "starred" }));

    expect(outline()).toEqual(["Starred", "Kept", "Kept"]);
    expect(countUnder("Starred", 2)).toBe("2 articles");
  });

  it("lists the results of a search, best match first", async () => {
    const inPassing = await createArticle({
      userId,
      feedId,
      title: "Weather",
      description: "Volcano ash",
      status: "READ_LATER",
    });
    const about = await article("Volcano erupts", "DISMISSED");
    const unrelated = await article("Island news", "UNREAD");
    for (const { id } of [inPassing, about, unrelated]) {
      await indexArticle(id);
    }

    render(await articleView({ view: "search", query: "volcano" }));

    expect(outline()).toEqual(["Search Results", "Volcano erupts", "Weather"]);
    expect(countUnder("Search Results", 2)).toBe("2 articles");
  });
});

describe("a view of a feed other than its inbox", () => {
  it.each([
    ["readLater", "Read Later", ["Saved one"]],
    ["history", "Dismissed", ["Dismissed one"]],
    ["filtered", "Filtered", ["Filtered one"]],
    [
      "all",
      "All articles",
      ["Filtered one", "Dismissed one", "Saved one", "Unread one"],
    ],
  ] as const)(
    "lists the feed's articles of %s under a section heading and count",
    async (view, heading, listed) => {
      const other = await createFeed({ userId });
      for (const status of ["READ_LATER", "DISMISSED", "FILTERED"] as const) {
        await createArticle({ userId, feedId: other.id, status });
      }
      await oneOfEach();

      render(await articleView({ view, scope: { feedId } }));

      expect(outline()).toEqual([heading, ...listed]);
      expect(countUnder(heading)).toBe(
        listed.length === 1 ? "1 article" : `${listed.length} articles`,
      );
    },
  );
});

describe("the empty state", () => {
  it.each([
    [
      "readLater",
      "Read Later",
      "Nothing saved for later",
      "Congratulations! Your read later list is empty.",
    ],
    [
      "starred",
      "Starred",
      "Nothing starred yet",
      "You haven't starred any articles yet.",
    ],
    [
      "history",
      "History",
      "Nothing dismissed yet",
      "Articles you dismiss will appear here.",
    ],
    [
      "filtered",
      "Filtered",
      "Nothing filtered out",
      "Nothing has been held back from you yet — neither by your interest profiles nor by your own Not interested calls.",
    ],
  ] as const)(
    "of %s stands below its title",
    async (view, heading, title, description) => {
      await article("Elsewhere", "UNREAD");

      render(await articleView({ view }));

      expect(outline()).toEqual([heading]);
      expect(countUnder(heading, 2)).toBe("0 articles");
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.getByText(description)).toBeInTheDocument();
    },
  );

  it.each(["volcano", ""])("of a search for %j", async (query) => {
    await indexArticle((await article("Elsewhere", "UNREAD")).id);

    render(await articleView({ view: "search", query }));

    expect(outline()).toEqual(["Search Results"]);
    expect(countUnder("Search Results", 2)).toBe("0 articles");
    expect(screen.getByText("No articles found")).toBeInTheDocument();
  });

  it.each([
    [
      "readLater",
      "Read Later",
      "Nothing saved for later",
      "No Ars articles are waiting in Read Later.",
    ],
    [
      "history",
      "Dismissed",
      "Nothing dismissed yet",
      "No Ars articles have been dismissed.",
    ],
    [
      "filtered",
      "Filtered",
      "Nothing filtered out",
      "No Ars articles have been filtered or marked as not interesting.",
    ],
    [
      "all",
      "All articles",
      "No articles yet",
      "There are no Ars articles to show.",
    ],
  ] as const)(
    "of a feed's %s names the feed",
    async (view, heading, title, description) => {
      render(await articleView({ view, scope: { feedId } }));

      expect(outline()).toEqual([heading]);
      expect(countUnder(heading)).toBeUndefined();
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.getByText(description)).toBeInTheDocument();
      expect(screen.queryByText("All caught up!")).not.toBeInTheDocument();
    },
  );
});

/** Where a pager link leads, as the page request in its URL. */
const pageBehind = (name: "Older" | "Newer"): PageRequest =>
  Object.fromEntries(
    new URL(
      screen.getByRole("link", { name }).getAttribute("href")!,
      "https://example.com",
    ).searchParams,
  );

describe("a paged view", () => {
  /** One article more than a page holds. */
  const moreThanAPage = async (status: ArticleStatus) => {
    for (let index = 0; index <= 50; index++) {
      const date = new Date(Date.UTC(2026, 8, 1, 0, index));
      await createArticle({
        userId,
        feedId,
        title: `Article ${index}`,
        status,
        starred: true,
        publicationDate: date,
        statusChangedAt: date,
      });
    }
  };

  it.each([
    ["starred", "DISMISSED", undefined],
    ["history", "DISMISSED", undefined],
    ["filtered", "FILTERED", undefined],
    ["history", "DISMISSED", () => ({ feedId })],
    ["filtered", "FILTERED", () => ({ feedId })],
    ["all", "UNREAD", () => ({ feedId })],
  ] as const)(
    "of %s articles pages through them, each page a new list",
    async (view, status, scope) => {
      await moreThanAPage(status);
      const show = (page?: PageRequest) =>
        articleView({ view, scope: scope?.(), page } as ComponentProps<
          typeof ArticleView
        >);

      const { rerender } = render(await show());

      expect(outline().slice(1, 3)).toEqual(["Article 50", "Article 49"]);
      expect(outline()).toHaveLength(51);
      expect(screen.getByText("51 articles")).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "Newer" }),
      ).not.toBeInTheDocument();

      rerender(await show(pageBehind("Older")));

      expect(outline().slice(1)).toEqual(["Article 0"]);
      expect(screen.getByText("51 articles")).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "Older" }),
      ).not.toBeInTheDocument();

      rerender(await show(pageBehind("Newer")));

      expect(outline()).toHaveLength(51);
      expect(
        screen.queryByRole("button", { name: /new article/ }),
      ).not.toBeInTheDocument();
    },
  );

  it("shows no pager when one page holds all its articles", async () => {
    await article("Only", "DISMISSED");

    render(await articleView({ view: "history" }));

    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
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

  it("gives way to a new list when the view changes", async () => {
    await oneOfEach();
    const { rerender } = render(await inbox({ feedId }));

    rerender(await articleView({ view: "all", scope: { feedId } }));

    expect(outline()).toHaveLength(5);
    expect(
      screen.queryByRole("button", { name: /new article/ }),
    ).not.toBeInTheDocument();
  });

  it("gives way to a new list when the search changes", async () => {
    await indexArticle((await article("Volcano erupts", "UNREAD")).id);
    await indexArticle((await article("Island news", "UNREAD")).id);
    const { rerender } = render(
      await articleView({ view: "search", query: "volcano" }),
    );

    rerender(await articleView({ view: "search", query: "island" }));

    expect(outline()).toEqual(["Search Results", "Island news"]);
    expect(
      screen.queryByRole("button", { name: /new article/ }),
    ).not.toBeInTheDocument();
  });
});
