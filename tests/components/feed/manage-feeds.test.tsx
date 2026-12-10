import { deleteCategory, deleteFeed } from "@/app/feed/actions";
import ManageFeeds from "@/app/feed/manage/page";
import type { Feed, FeedCategory } from "@/generated/prisma/client";
import { listFeedsByCategory } from "@/lib/repository/feedRepository";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/feed/actions", () => ({
  createCategory: vi.fn(),
  createFeed: vi.fn(),
  deleteCategory: vi.fn().mockResolvedValue(undefined),
  deleteFeed: vi.fn().mockResolvedValue(undefined),
  getCategories: vi.fn().mockResolvedValue([]),
  getFeedFilters: vi
    .fn()
    .mockResolvedValue({ interests: [], disinterests: [] }),
  importOpml: vi.fn(),
  updateCategory: vi.fn(),
  updateFeed: vi.fn(),
}));

vi.mock("@/lib/repository/feedRepository", () => ({
  listFeedsByCategory: vi.fn(),
}));

vi.mock("@/lib/repository/userRepository", () => ({
  getUserId: vi.fn().mockResolvedValue("reader"),
}));

// An async server component, which the client renderer cannot render.
vi.mock("@/components/navigation/top-navigation", () => ({
  default: () => null,
}));

afterEach(() => {
  vi.clearAllMocks();
});

const timestamps = { createdAt: new Date(0), updatedAt: new Date(0) };

const category: FeedCategory = {
  id: 3,
  name: "Tech",
  userId: "reader",
  icon: null,
  ...timestamps,
};

const makeFeed = (overrides: Partial<Feed>) => ({
  id: 7,
  title: "Kernel News",
  link: "https://example.com/kernel.xml",
  userId: "reader",
  autoRefresh: true,
  lastFetched: new Date(0),
  feedCategoryId: null,
  iconCheckedAt: null,
  icon: null,
  ...timestamps,
  ...overrides,
});

type Groups = Awaited<ReturnType<typeof listFeedsByCategory>>;

const renderPage = async (groups: Groups) => {
  vi.mocked(listFeedsByCategory).mockResolvedValue(groups);
  render(await ManageFeeds());
  return userEvent.setup();
};

const groups: Groups = [
  { category: { ...category, id: 4, name: "Art" }, feeds: [] },
  { category, feeds: [makeFeed({ feedCategoryId: 3 })] },
  {
    category: null,
    feeds: [makeFeed({ id: 8, title: "Quiet Blog", autoRefresh: false })],
  },
];

const buttonNames = () =>
  screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent);

describe("Manage Feeds page", () => {
  it("lists the reader's feeds under their categories", async () => {
    await renderPage(groups);

    expect(listFeedsByCategory).toHaveBeenCalledWith("reader");
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["Art", "Tech", "Uncategorized"]);
    expect(screen.getByText("No feeds")).toBeInTheDocument();

    const [active, paused] = screen.getAllByRole("listitem");
    expect(
      within(active).getByRole("link", { name: "Kernel News" }),
    ).toHaveAttribute("href", "/feed/7");
    expect(active).toHaveTextContent("https://example.com/kernel.xml");
    expect(active).not.toHaveTextContent("Paused");
    expect(paused).toHaveTextContent("Paused");
  });

  it("offers edit and delete by name, except for Uncategorized", async () => {
    await renderPage(groups);

    expect(buttonNames()).toEqual([
      "Add Feed",
      "Add Category",
      "Import or export feeds",
      "Edit category Art",
      "Delete category Art",
      "Edit category Tech",
      "Delete category Tech",
      "Edit feed Kernel News",
      "Delete feed Kernel News",
      "Edit feed Quiet Blog",
      "Delete feed Quiet Blog",
    ]);
  });

  it("keeps the actions when there is nothing to list", async () => {
    await renderPage([]);

    expect(screen.getByText("No feeds added yet")).toBeInTheDocument();
    expect(buttonNames()).toEqual([
      "Add Feed",
      "Add Category",
      "Import or export feeds",
    ]);
  });

  it.each([
    ["Add Feed", "Add A New Feed"],
    ["Add Category", "Add a new category"],
    ["Edit feed Kernel News", "Edit feed"],
    ["Edit category Tech", "Edit category"],
  ])("%s opens its dialog", async (button, dialog) => {
    const user = await renderPage(groups);

    await user.click(screen.getByRole("button", { name: button }));

    expect(
      await screen.findByRole("dialog", { name: dialog }),
    ).toBeInTheDocument();
  });

  it.each([
    ["Delete feed Kernel News", "Delete Kernel News?", deleteFeed, 7],
    ["Delete category Tech", "Delete Tech?", deleteCategory, 3],
  ])(
    "%s asks first, then stays on the page",
    async (button, question, action, id) => {
      const user = await renderPage(groups);

      await user.click(screen.getByRole("button", { name: button }));
      const dialog = await screen.findByRole("alertdialog", { name: question });
      expect(action).not.toHaveBeenCalled();

      await user.click(within(dialog).getByRole("button", { name: "Delete" }));

      expect(action).toHaveBeenCalledWith(id);
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      for (const { value } of vi.mocked(useRouter).mock.results) {
        expect(value.push).not.toHaveBeenCalled();
      }
    },
  );

  it("exports through a download link to the OPML route", async () => {
    const user = await renderPage(groups);

    await user.click(
      screen.getByRole("button", { name: "Import or export feeds" }),
    );

    const item = await screen.findByRole("menuitem", { name: "Export OPML" });
    expect(item).toHaveAttribute("href", "/api/opml");
    expect(item).toHaveAttribute("download", "briefing-officer.opml");
  });

  it("opens the import dialog, also after it was dismissed", async () => {
    const user = await renderPage(groups);

    for (let round = 0; round < 2; round++) {
      await user.click(
        screen.getByRole("button", { name: "Import or export feeds" }),
      );
      await user.click(
        await screen.findByRole("menuitem", { name: "Import OPML" }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Import OPML" });
      await user.keyboard("{Escape}");
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
    }
  });
});
