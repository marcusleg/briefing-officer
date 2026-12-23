import ArticleCardActions from "@/components/article/article-card-actions";
import { useNotInterested } from "@/components/article/triage";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardArticle } from "../../helpers/cardArticle";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsUnread: vi.fn().mockResolvedValue(undefined),
  undoArticleStatusChange: vi.fn().mockResolvedValue(undefined),
  markArticleAsReadLater: vi.fn().mockResolvedValue(undefined),
  starArticle: vi.fn().mockResolvedValue(undefined),
  unstarArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsNotInteresting: vi.fn().mockResolvedValue(undefined),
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

const article = cardArticle({ id: 1, feed: { id: 7, title: "Feed" } });

const Actions = (props: {
  article: CardArticle;
  currentPage?: "text-summary";
}) => (
  <ArticleCardActions
    {...props}
    notInterested={useNotInterested(props.article)}
  />
);

describe("ArticleCardActions", () => {
  it("hides the text summary entry on the text summary page", () => {
    render(<Actions article={article} currentPage="text-summary" />);

    expect(
      screen.queryByRole("link", { name: /text summary/i }),
    ).not.toBeInTheDocument();
  });

  it("links to the text summary page in both layouts", () => {
    render(<Actions article={article} />);

    // Both the mobile (md:hidden) and desktop (hidden md:flex) layouts render
    // into the DOM simultaneously; CSS, not JS, decides which is visible.
    const links = screen.getAllByRole("link", { name: /text summary/i });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/feed/7/article/1/text-summary");
  });

  it("shows the reading time in both layouts", () => {
    render(<Actions article={cardArticle({ readingTime: "4 min read" })} />);

    expect(screen.getAllByText("4 min read")).toHaveLength(2);
  });

  it("shows no reading time for an article without one", () => {
    render(<Actions article={cardArticle({ readingTime: null })} />);

    expect(screen.queryByText(/min read/)).not.toBeInTheDocument();
  });
});
