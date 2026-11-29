import ToggleReadLaterButton from "@/components/article/toggle-read-later-button";
import {
  markArticleAsReadLater,
  markArticleAsUnread,
  undoArticleStatusChange,
} from "@/lib/repository/articleRepository";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Action, toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/repository/articleRepository", () => ({
  markArticleAsReadLater: vi.fn(),
  markArticleAsUnread: vi.fn(),
  undoArticleStatusChange: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("sonner", () => ({
  toast: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

const article = { id: 1, status: "DISMISSED", title: "Test article" } as any;

const clickUndo = async () => {
  const [, options] = vi.mocked(toast).mock.calls[0];
  await (options!.action as Action).onClick({} as never);
};

describe("ToggleReadLaterButton", () => {
  it("undoes saving a dismissed article for later back to Dismissed", async () => {
    vi.mocked(markArticleAsReadLater).mockResolvedValue("DISMISSED");
    render(<ToggleReadLaterButton article={article} />);

    await userEvent.click(screen.getByRole("button"));
    await clickUndo();

    expect(markArticleAsReadLater).toHaveBeenCalledWith(1);
    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "DISMISSED");
  });

  it("undoes taking an article out of Read Later back to Read Later", async () => {
    vi.mocked(markArticleAsUnread).mockResolvedValue("READ_LATER");
    render(
      <ToggleReadLaterButton article={{ ...article, status: "READ_LATER" }} />,
    );

    await userEvent.click(screen.getByRole("button"));
    await clickUndo();

    expect(markArticleAsUnread).toHaveBeenCalledWith(1);
    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "READ_LATER");
  });
});
