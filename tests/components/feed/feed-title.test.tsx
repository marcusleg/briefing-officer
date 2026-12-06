import FeedTitle from "@/app/feed/feed-title";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("FeedTitle", () => {
  it("shows the article count when given one", () => {
    render(<FeedTitle title="History" articleCount={3} />);

    expect(screen.getByText("3 articles")).toBeInTheDocument();
  });

  it("shows no count when none is given", () => {
    render(<FeedTitle title="Read Later" />);

    expect(
      screen.getByRole("heading", { name: "Read Later" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/articles/)).not.toBeInTheDocument();
  });

  it("shows no separator or update time when it has neither", () => {
    render(<FeedTitle title="Read Later" />);

    expect(screen.queryByText("•")).not.toBeInTheDocument();
    expect(screen.queryByText(/Last updated/)).not.toBeInTheDocument();
  });
});
