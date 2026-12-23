import ArticleCard from "@/components/article/article-card";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardArticle } from "../../helpers/cardArticle";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsReadLater: vi.fn().mockResolvedValue(undefined),
  starArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsNotInteresting: vi.fn().mockResolvedValue(undefined),
  undoArticleStatusChange: vi.fn().mockResolvedValue(undefined),
  markArticleAsUnread: vi.fn().mockResolvedValue(undefined),
  unstarArticle: vi.fn().mockResolvedValue(undefined),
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

const article = cardArticle({
  lead: "The kernel drops strncpy after years of cleanup.",
});

describe("ArticleCard", () => {
  it("shows the lead once the worker has written it", () => {
    render(<ArticleCard article={article} />);

    expect(
      screen.getByText("The kernel drops strncpy after years of cleanup."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names the author", () => {
    render(<ArticleCard article={{ ...article, author: "Jane Doe" }} />);

    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
  });

  it("announces that the lead is being written while it is missing", () => {
    render(<ArticleCard article={{ ...article, lead: null }} />);

    expect(
      screen.getByRole("status", { name: "Writing lead" }),
    ).toBeInTheDocument();
  });

  it("points to the original article when there is no scraped text", () => {
    render(
      <ArticleCard article={{ ...article, lead: null, hasText: false }} />,
    );

    expect(screen.getByText(/no content available/i)).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
