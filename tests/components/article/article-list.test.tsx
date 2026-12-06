import {
  dismissArticle,
  markArticleAsNotInteresting,
  markArticleAsReadLater,
} from "@/app/feed/article-actions";
import ArticleList from "@/components/article/article-list";
import { LiveUpdatesContext } from "@/components/live-updates";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsReadLater: vi.fn().mockResolvedValue(undefined),
  archiveArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsNotInteresting: vi.fn().mockResolvedValue(undefined),
  undoArticleStatusChange: vi.fn().mockResolvedValue(undefined),
  markArticleAsUnread: vi.fn().mockResolvedValue(undefined),
  unarchiveArticle: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("sonner", () => ({
  toast: vi.fn(),
}));

vi.mock("@/lib/ai/services/filterSuggestionService", () => ({
  suggestFilterKeywords: vi.fn(),
}));

vi.mock("@/app/feed/actions", () => ({
  addFeedFilter: vi.fn().mockResolvedValue(undefined),
  removeFeedFilter: vi.fn().mockResolvedValue(undefined),
}));

const article = (
  id: number,
  title = `Article ${id}`,
  status: "UNREAD" | "READ_LATER" = "UNREAD",
) =>
  ({
    id,
    title,
    link: `https://example.com/${id}`,
    publicationDate: new Date("2026-09-01T00:00:00Z"),
    status,
    archived: false,
    filterReason: null,
    feedId: 1,
    feed: { id: 1, title: "Feed" },
    lead: { text: `Lead ${id}` },
    scrape: { textContent: "body", author: "" },
  }) as any;

const cardOf = (title: string) =>
  screen.getByText(title).closest('[data-slot="card"]');

describe("ArticleList", () => {
  it("shows every article it mounts with", () => {
    render(<ArticleList articles={[article(1), article(2)]} />);

    expect(screen.getByText("Article 1")).toBeInTheDocument();
    expect(screen.getByText("Article 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new article/ })).toBeNull();
  });

  it("holds back articles that arrive later and counts them", () => {
    const { rerender } = render(<ArticleList articles={[article(2)]} />);

    rerender(<ArticleList articles={[article(3), article(2)]} />);

    expect(screen.queryByText("Article 3")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show 1 new article" }),
    ).toBeInTheDocument();

    rerender(<ArticleList articles={[article(4), article(3), article(2)]} />);
    expect(
      screen.getByRole("button", { name: "Show 2 new articles" }),
    ).toBeInTheDocument();
  });

  it("merges held articles in server order when the button is clicked", async () => {
    const { rerender } = render(<ArticleList articles={[article(2)]} />);
    rerender(<ArticleList articles={[article(3), article(2)]} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Show 1 new article" }),
    );

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual([
      "Article 3",
      "Article 2",
    ]);
    expect(screen.queryByRole("button", { name: /new article/ })).toBeNull();
  });

  it("keeps the highlighted article when held articles are shown", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(2), article(1)]} />,
    );
    await userEvent.click(screen.getByText("Article 1"));
    rerender(<ArticleList articles={[article(3), article(2), article(1)]} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Show 1 new article" }),
    );

    expect(cardOf("Article 1")).toHaveClass("border-primary");
    expect(cardOf("Article 2")).not.toHaveClass("border-primary");
    expect(cardOf("Article 3")).not.toHaveClass("border-primary");
  });

  it("shows articles arriving below the last one on screen at once", () => {
    const { rerender } = render(
      <ArticleList articles={[article(3), article(2)]} />,
    );

    rerender(<ArticleList articles={[article(2), article(1)]} />);

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual([
      "Article 2",
      "Article 1",
    ]);
    expect(screen.queryByRole("button", { name: /new article/ })).toBeNull();
  });

  it("holds back an article arriving between ones on screen", () => {
    const { rerender } = render(
      <ArticleList articles={[article(3), article(1)]} />,
    );

    rerender(<ArticleList articles={[article(3), article(2), article(1)]} />);

    expect(screen.queryByText("Article 2")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show 1 new article" }),
    ).toBeInTheDocument();
  });

  it("updates an article already on screen in place", () => {
    const { rerender } = render(<ArticleList articles={[article(1)]} />);

    rerender(<ArticleList articles={[article(1, "Article 1 (updated)")]} />);

    expect(screen.getByText("Article 1 (updated)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new article/ })).toBeNull();
  });

  it("drops an article the server no longer returns", () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2)]} />,
    );

    rerender(<ArticleList articles={[article(2)]} />);

    expect(screen.queryByText("Article 1")).toBeNull();
    expect(screen.getByText("Article 2")).toBeInTheDocument();
  });

  it("merges new articles at once while a user refresh is active", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <LiveUpdatesContext.Provider
        value={{ userRefreshActive: true, noteUserRefresh: () => {} }}
      >
        {children}
      </LiveUpdatesContext.Provider>
    );
    const { rerender } = render(<ArticleList articles={[article(2)]} />, {
      wrapper,
    });

    rerender(<ArticleList articles={[article(3), article(2)]} />);

    expect(screen.getByText("Article 3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new article/ })).toBeNull();
  });

  it("highlights the article that took the place of one dismissed", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2), article(3)]} />,
    );
    await userEvent.keyboard("n");
    await userEvent.keyboard("m");

    rerender(<ArticleList articles={[article(2), article(3)]} />);

    expect(cardOf("Article 2")).toHaveClass("border-primary");
    expect(cardOf("Article 3")).not.toHaveClass("border-primary");
  });

  it("continues past the moved highlight when the reader presses n", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2), article(3)]} />,
    );
    await userEvent.keyboard("n");
    await userEvent.keyboard("m");
    rerender(<ArticleList articles={[article(2), article(3)]} />);

    await userEvent.keyboard("n");

    expect(cardOf("Article 3")).toHaveClass("border-primary");
    expect(cardOf("Article 2")).not.toHaveClass("border-primary");
  });

  it("highlights the new last article when the last one is dismissed", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2)]} />,
    );
    await userEvent.keyboard("n");
    await userEvent.keyboard("n");
    await userEvent.keyboard("m");

    rerender(<ArticleList articles={[article(1)]} />);

    expect(cardOf("Article 1")).toHaveClass("border-primary");
  });

  it("forgets the selection when the last remaining article is dismissed", async () => {
    const { rerender } = render(<ArticleList articles={[article(1)]} />);
    await userEvent.keyboard("n");
    await userEvent.keyboard("m");
    rerender(<ArticleList articles={[]} />);

    // An article arriving after the list emptied must not inherit the
    // highlight of the article that was dismissed.
    rerender(<ArticleList articles={[article(2)]} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Show 1 new article" }),
    );

    expect(cardOf("Article 2")).not.toHaveClass("border-primary");

    await userEvent.keyboard("n");

    expect(cardOf("Article 2")).toHaveClass("border-primary");
  });

  it("keeps the highlight when an article above it is dismissed", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2), article(3)]} />,
    );
    await userEvent.keyboard("n");
    await userEvent.keyboard("n");

    rerender(<ArticleList articles={[article(2), article(3)]} />);

    expect(cardOf("Article 2")).toHaveClass("border-primary");

    await userEvent.keyboard("n");

    expect(cardOf("Article 3")).toHaveClass("border-primary");
  });

  it("moves the highlight on while new articles are still held back", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2), article(3)]} />,
    );
    await userEvent.keyboard("n");
    await userEvent.keyboard("n");
    await userEvent.keyboard("m");

    rerender(
      <ArticleList
        articles={[article(9), article(8), article(1), article(3)]}
      />,
    );

    expect(cardOf("Article 3")).toHaveClass("border-primary");

    await userEvent.click(
      screen.getByRole("button", { name: "Show 2 new articles" }),
    );

    expect(cardOf("Article 3")).toHaveClass("border-primary");
    expect(cardOf("Article 9")).not.toHaveClass("border-primary");
  });

  it("moves the highlight on while a user refresh merges new articles", async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <LiveUpdatesContext.Provider
        value={{ userRefreshActive: true, noteUserRefresh: () => {} }}
      >
        {children}
      </LiveUpdatesContext.Provider>
    );
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2), article(3)]} />,
      { wrapper },
    );
    await userEvent.keyboard("n");
    await userEvent.keyboard("n");
    await userEvent.keyboard("m");

    rerender(
      <ArticleList
        articles={[article(9), article(8), article(1), article(3)]}
      />,
    );

    expect(cardOf("Article 3")).toHaveClass("border-primary");
    expect(cardOf("Article 9")).not.toHaveClass("border-primary");
  });

  it("keeps the highlight in place when the selected article moves to Read Later", async () => {
    const { rerender } = render(
      <ArticleList
        articles={[
          article(1),
          article(2),
          article(3),
          article(4, undefined, "READ_LATER"),
        ]}
      />,
    );
    await userEvent.click(screen.getByText("Article 2"));

    // Article 2 was marked Read Later: it keeps its id but leaves the unread
    // group, landing after the other unread articles. Article 3 takes over
    // Article 2's old row.
    rerender(
      <ArticleList
        articles={[
          article(1),
          article(3),
          article(2, undefined, "READ_LATER"),
          article(4, undefined, "READ_LATER"),
        ]}
      />,
    );

    expect(cardOf("Article 3")).toHaveClass("border-primary");
    expect(cardOf("Article 2")).not.toHaveClass("border-primary");

    await userEvent.keyboard("n");

    expect(cardOf("Article 2")).toHaveClass("border-primary");
    expect(cardOf("Article 3")).not.toHaveClass("border-primary");
  });

  it("shows the Read Later heading above the first Read Later article", () => {
    render(
      <ArticleList
        articles={[
          article(1),
          article(2, undefined, "READ_LATER"),
          article(3, undefined, "READ_LATER"),
        ]}
        readLaterHeading={<h2>Read Later</h2>}
      />,
    );

    const heading = screen.getByRole("heading", { name: "Read Later" });
    expect(
      cardOf("Article 1")!.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      heading.compareDocumentPosition(cardOf("Article 2")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("leaves out the Read Later heading when nothing is saved for later", () => {
    render(
      <ArticleList
        articles={[article(1), article(2)]}
        readLaterHeading={<h2>Read Later</h2>}
      />,
    );

    expect(screen.queryByRole("heading", { name: "Read Later" })).toBeNull();
  });

  it("moves the highlight across the Read Later heading with n and p", async () => {
    render(
      <ArticleList
        articles={[article(1), article(2, undefined, "READ_LATER")]}
        readLaterHeading={<h2>Read Later</h2>}
      />,
    );

    await userEvent.keyboard("nn");
    expect(cardOf("Article 2")).toHaveClass("border-primary");

    await userEvent.keyboard("p");
    expect(cardOf("Article 1")).toHaveClass("border-primary");
  });

  it("scrolls the article the reader moves to into view", async () => {
    render(<ArticleList articles={[article(1), article(2)]} />);
    vi.mocked(Element.prototype.scrollIntoView).mockClear();

    await userEvent.keyboard("nn");

    expect(
      vi.mocked(Element.prototype.scrollIntoView).mock.contexts.at(-1),
    ).toBe(cardOf("Article 2"));
  });

  describe("triage keys", () => {
    it("v opens the source and leaves the article alone", async () => {
      vi.mocked(dismissArticle).mockClear();
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      render(<ArticleList articles={[article(1)]} />);
      await userEvent.keyboard("n");

      await userEvent.keyboard("v");

      expect(open).toHaveBeenCalledWith("https://example.com/1", "_blank");
      expect(dismissArticle).not.toHaveBeenCalled();
      open.mockRestore();
    });

    it("l saves the selected article to Read Later", async () => {
      vi.mocked(markArticleAsReadLater).mockClear();
      render(<ArticleList articles={[article(1), article(2)]} />);
      await userEvent.keyboard("nn");

      await userEvent.keyboard("l");

      expect(markArticleAsReadLater).toHaveBeenCalledExactlyOnceWith(2);
    });

    it("l leaves an article already in Read Later as it is", async () => {
      vi.mocked(markArticleAsReadLater).mockClear();
      render(<ArticleList articles={[article(1, "A", "READ_LATER")]} />);
      await userEvent.keyboard("n");

      await userEvent.keyboard("l");

      expect(markArticleAsReadLater).not.toHaveBeenCalled();
    });

    it("x marks the selected article Not Interested and shows the popover", async () => {
      vi.mocked(markArticleAsNotInteresting).mockClear();
      vi.mocked(suggestFilterKeywords).mockResolvedValue(["press releases"]);
      render(<ArticleList articles={[article(1), article(2)]} />);
      await userEvent.keyboard("nn");

      await userEvent.keyboard("x");

      expect(markArticleAsNotInteresting).toHaveBeenCalledExactlyOnceWith(2);
      expect(
        await screen.findByText("Marked as not interested"),
      ).toBeInTheDocument();
      expect(
        await screen.findByRole("button", { name: "press releases" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    });

    it("ignores the keys with nothing selected", async () => {
      vi.mocked(markArticleAsReadLater).mockClear();
      vi.mocked(markArticleAsNotInteresting).mockClear();
      render(<ArticleList articles={[article(1)]} />);

      await userEvent.keyboard("lx");

      expect(markArticleAsReadLater).not.toHaveBeenCalled();
      expect(markArticleAsNotInteresting).not.toHaveBeenCalled();
    });
  });
});
