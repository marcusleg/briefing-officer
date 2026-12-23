import type { AnyNode } from "domhandler";
import { DomUtils, parseDocument } from "htmlparser2";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: vi.fn(() => "/feed"),
}));

import FeedNavigation from "@/components/navigation/feed-navigation";
import { SidebarProvider } from "@/components/ui/sidebar";
import { auth } from "@/lib/auth";

let userId: string;

beforeEach(async () => {
  userId = (await createUser()).id;
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);
});

const renderSidebar = async () =>
  parseDocument(
    renderToStaticMarkup(
      createElement(SidebarProvider, null, await FeedNavigation()),
    ),
  );

const textOf = (node: AnyNode): string[] =>
  DomUtils.isText(node)
    ? [node.data]
    : DomUtils.getChildren(node).flatMap(textOf);

/** The sidebar's group labels and feeds, each feed followed by its badge. */
const sidebarLines = async () =>
  DomUtils.findAll(
    ({ attribs }) =>
      ["group-label", "menu-item"].includes(attribs["data-sidebar"]),
    (await renderSidebar()).children,
  ).map((element) => textOf(element).join(" "));

describe("the sidebar's feeds", () => {
  it("come in alphabetical order regardless of case, uncategorized first", async () => {
    const zoo = await createCategory({ userId, name: "Zoo" });
    const music = await createCategory({ userId, name: "Music" });
    const art = await createCategory({ userId, name: "art" });
    await createFeed({ userId, title: "Gamma", feedCategoryId: zoo.id });
    await createFeed({ userId, title: "beta", feedCategoryId: zoo.id });
    await createFeed({ userId, title: "Alpha", feedCategoryId: zoo.id });
    await createFeed({ userId, title: "Notes", feedCategoryId: music.id });
    await createFeed({ userId, title: "easel", feedCategoryId: art.id });
    await createFeed({ userId, title: "Second" });
    await createFeed({ userId, title: "first" });

    expect(await sidebarLines()).toEqual([
      "Uncategorized",
      "first",
      "Second",
      "art",
      "easel",
      "Music",
      "Notes",
      "Zoo",
      "Alpha",
      "beta",
      "Gamma",
    ]);
  });

  it("carry a badge with their unread articles", async () => {
    const category = await createCategory({ userId, name: "News" });
    const daily = await createFeed({
      userId,
      title: "Daily",
      feedCategoryId: category.id,
    });
    const loose = await createFeed({ userId, title: "Loose" });
    await createFeed({ userId, title: "Quiet" });
    await createArticle({ userId, feedId: daily.id });
    await createArticle({ userId, feedId: daily.id });
    await createArticle({ userId, feedId: daily.id, status: "READ_LATER" });
    await createArticle({ userId, feedId: loose.id });

    expect(await sidebarLines()).toEqual([
      "Uncategorized",
      "Loose 1",
      "Quiet",
      "News",
      "Daily 2",
    ]);
  });
});
