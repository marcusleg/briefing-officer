import { starArticle, unstarArticle } from "@/app/feed/article-actions";
import ToggleStarredButton from "@/components/article/toggle-starred-button";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Action, toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardArticle } from "../../helpers/cardArticle";

vi.mock("@/app/feed/article-actions", () => ({
  starArticle: vi.fn().mockResolvedValue(undefined),
  unstarArticle: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("sonner", () => ({
  toast: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

const article = cardArticle({ id: 1, starred: false });

const clickUndo = async () => {
  const [, options] = vi.mocked(toast).mock.calls[0];
  await (options!.action as Action).onClick({} as never);
};

describe("ToggleStarredButton", () => {
  it("stars an article, and Undo unstars it", async () => {
    render(<ToggleStarredButton article={article} />);

    await userEvent.hover(screen.getByRole("button"));
    expect(await screen.findByText("Star")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button"));
    expect(starArticle).toHaveBeenCalledWith(1);
    expect(toast).toHaveBeenCalledWith("Article Starred", expect.anything());

    await clickUndo();
    expect(unstarArticle).toHaveBeenCalledWith(1);
  });

  it("unstars a starred article, and Undo stars it again", async () => {
    render(<ToggleStarredButton article={{ ...article, starred: true }} />);

    await userEvent.hover(screen.getByRole("button"));
    expect(await screen.findByText("Unstar")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button"));
    expect(unstarArticle).toHaveBeenCalledWith(1);
    expect(toast).toHaveBeenCalledWith("Article Unstarred", expect.anything());

    await clickUndo();
    expect(starArticle).toHaveBeenCalledWith(1);
  });
});
