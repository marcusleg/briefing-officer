import { beforeEach, describe, expect, it, vi } from "vitest";
import { elements } from "../helpers/elements";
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

import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import FeedById from "@/app/feed/[feedId]/page";
import FeedCategory from "@/app/feed/category/[categoryId]/page";
import DismissOlderButton from "@/app/feed/dismiss-older-button";
import RefreshButton from "@/app/feed/refresh-button";
import type { ArticleStatus } from "@/generated/prisma/client";
import { auth } from "@/lib/auth";

let userId: string;

beforeEach(async () => {
  userId = (await createUser()).id;
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);
});

/** The components on the page whose name says they are a button, in order. */
const buttonsOn = (page: React.ReactNode) =>
  elements(page)
    .map(({ type }) => type)
    .filter((type) => typeof type === "function" && /Button$/.test(type.name));

const feedPage = (feedId: number, show?: string) =>
  FeedById({
    params: Promise.resolve({ feedId: String(feedId) }),
    searchParams: Promise.resolve({ show }),
  });

const categoryPage = (categoryId: number) =>
  FeedCategory({
    params: Promise.resolve({ categoryId: String(categoryId) }),
  });

describe("heading actions", () => {
  it("are View, Dismiss and Refresh on a feed's page", async () => {
    const feed = await createFeed({ userId });

    const page = await feedPage(feed.id);

    expect(buttonsOn(page)).toEqual([
      FeedViewButton,
      DismissOlderButton,
      RefreshButton,
    ]);
  });

  it("are Dismiss and Refresh on a category's page", async () => {
    const category = await createCategory({ userId });

    const page = await categoryPage(category.id);

    expect(buttonsOn(page)).toEqual([DismissOlderButton, RefreshButton]);
  });
});

describe("another reader's", () => {
  /** What Next.js throws for `notFound()`. */
  const notFoundError = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

  it("feed is not found", async () => {
    const theirs = await createFeed({ userId: (await createUser()).id });

    await expect(feedPage(theirs.id)).rejects.toMatchObject(notFoundError);
  });

  it("category is not found", async () => {
    const theirs = await createCategory({ userId: (await createUser()).id });

    await expect(categoryPage(theirs.id)).rejects.toMatchObject(notFoundError);
  });
});

/** The props of the page's Dismiss older button. */
const dismissOlderOn = (page: React.ReactNode) =>
  elements(page).find(({ type }) => type === DismissOlderButton)?.props;

/**
 * A category with one feed that holds one article of each given status.
 * Returns the ids of both.
 */
const feedWith = async (...statuses: ArticleStatus[]) => {
  const category = await createCategory({ userId });
  const feed = await createFeed({ userId, feedCategoryId: category.id });
  for (const status of statuses) {
    await createArticle({ userId, feedId: feed.id, status });
  }
  return { feedId: feed.id, categoryId: category.id };
};

/** The `?show=` values of the views that offer Dismiss older. */
const unreadViews = [
  ["inbox", undefined],
  ["All articles", "all"],
] as const;

describe("Dismiss older", () => {
  it.each(unreadViews)(
    "is offered on a feed's %s view when the feed has unread articles",
    async (_, show) => {
      const { feedId } = await feedWith("UNREAD");

      expect(dismissOlderOn(await feedPage(feedId, show))).toMatchObject({
        disabled: false,
        scope: { feedId },
      });
    },
  );

  it.each(["read-later", "dismissed", "filtered"])(
    "is disabled on a feed's %s view",
    async (show) => {
      const { feedId } = await feedWith(
        "UNREAD",
        "READ_LATER",
        "DISMISSED",
        "FILTERED",
      );

      expect(dismissOlderOn(await feedPage(feedId, show))).toMatchObject({
        disabled: true,
      });
    },
  );

  it.each(unreadViews)(
    "is disabled on a feed's %s view without unread articles",
    async (_, show) => {
      const { feedId } = await feedWith("READ_LATER", "DISMISSED");

      expect(dismissOlderOn(await feedPage(feedId, show))).toMatchObject({
        disabled: true,
      });
    },
  );

  it("is offered on a category with unread articles", async () => {
    const { categoryId } = await feedWith("UNREAD");

    expect(dismissOlderOn(await categoryPage(categoryId))).toMatchObject({
      disabled: false,
      scope: { categoryId },
    });
  });

  it("is disabled on a category without unread articles", async () => {
    const { categoryId } = await feedWith("READ_LATER");

    expect(dismissOlderOn(await categoryPage(categoryId))).toMatchObject({
      disabled: true,
    });
  });
});
