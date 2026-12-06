import {
  markArticleAsReadLater,
  markArticleAsUnread,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import ToggleReadLaterButton from "@/components/article/toggle-read-later-button";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Action, toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/feed/article-actions", () => ({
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

  it("calls onAfterReadLater once the article is saved for later", async () => {
    const onAfterReadLater = vi.fn();
    render(
      <ToggleReadLaterButton
        article={article}
        onAfterReadLater={onAfterReadLater}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Read Later" }));

    expect(markArticleAsReadLater).toHaveBeenCalledWith(1);
    expect(onAfterReadLater).toHaveBeenCalledOnce();
  });

  it("does not call onAfterReadLater when taking an article out", async () => {
    const onAfterReadLater = vi.fn();
    render(
      <ToggleReadLaterButton
        article={{ ...article, status: "READ_LATER" }}
        onAfterReadLater={onAfterReadLater}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Remove from Read Later" }),
    );

    expect(onAfterReadLater).not.toHaveBeenCalled();
  });
});
