import { beforeEach, describe, expect, it, vi } from "vitest";
import { elements } from "../helpers/elements";
import { createCategory, createFeed, createUser } from "../helpers/factories";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import DismissOlderButton from "@/app/feed/[feedId]/dismiss-older-button";
import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import FeedById from "@/app/feed/[feedId]/page";
import RefreshFeedButton from "@/app/feed/[feedId]/refresh-feed-button";
import DismissOlderCategoryButton from "@/app/feed/category/[categoryId]/dismiss-older-button";
import FeedCategory from "@/app/feed/category/[categoryId]/page";
import RefreshCategoryButton from "@/app/feed/category/[categoryId]/refresh-category-button";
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

describe("heading actions", () => {
  it("are View, Dismiss and Refresh on a feed's page", async () => {
    const feed = await createFeed({ userId });

    const page = await FeedById({
      params: Promise.resolve({ feedId: String(feed.id) }),
      searchParams: Promise.resolve({}),
    });

    expect(buttonsOn(page)).toEqual([
      FeedViewButton,
      DismissOlderButton,
      RefreshFeedButton,
    ]);
  });

  it("are Dismiss and Refresh on a category's page", async () => {
    const category = await createCategory({ userId });

    const page = await FeedCategory({
      params: Promise.resolve({ categoryId: String(category.id) }),
    });

    expect(buttonsOn(page)).toEqual([
      DismissOlderCategoryButton,
      RefreshCategoryButton,
    ]);
  });
});
