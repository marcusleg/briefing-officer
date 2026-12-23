import {
  dismissArticle,
  markArticleAsUnread,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import DismissButton from "@/components/article/dismiss-button";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Action, toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardArticle } from "../../helpers/cardArticle";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn().mockResolvedValue(undefined),
  markArticleAsUnread: vi.fn().mockResolvedValue(undefined),
  undoArticleStatusChange: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("sonner", () => ({
  toast: vi.fn(),
}));

// The "components" project has no global mock-clearing setup (unlike the
// "node" project's vitest.setup.ts), so the toast mock's call history would
// otherwise accumulate across tests in this file — and the Undo test below
// depends on `mock.calls[0]` being its own click, not an earlier test's.
afterEach(() => {
  vi.clearAllMocks();
});

const unreadArticle = cardArticle({ id: 1, status: "UNREAD" });

describe("DismissButton", () => {
  it("calls onAfterDismiss after dismissing", async () => {
    const onAfterDismiss = vi.fn();
    render(
      <DismissButton article={unreadArticle} onAfterDismiss={onAfterDismiss} />,
    );

    await userEvent.click(screen.getByRole("button", { name: /dismiss/i }));

    expect(onAfterDismiss).toHaveBeenCalledOnce();
  });

  it("does not call onAfterDismiss when restoring", async () => {
    const onAfterDismiss = vi.fn();
    const dismissedArticle = cardArticle({ status: "DISMISSED" });
    render(
      <DismissButton
        article={dismissedArticle}
        onAfterDismiss={onAfterDismiss}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /restore/i }));

    expect(onAfterDismiss).not.toHaveBeenCalled();
  });

  it.each(["DISMISSED", "FILTERED"] as const)(
    "offers Restore for a %s article",
    (status) => {
      render(<DismissButton article={{ ...unreadArticle, status }} />);

      expect(screen.getByRole("button", { name: /restore/i })).toBeTruthy();
    },
  );

  it("offers Dismiss, not Restore, for a READ_LATER article", () => {
    render(
      <DismissButton article={{ ...unreadArticle, status: "READ_LATER" }} />,
    );

    expect(screen.getByRole("button", { name: /dismiss/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /restore/i })).not.toBeTruthy();
  });

  it("undoes a restore back to the status the server reports the article held", async () => {
    // The page may be stale: the server's answer is what the article held.
    vi.mocked(markArticleAsUnread).mockResolvedValueOnce("FILTERED");
    render(
      <DismissButton article={{ ...unreadArticle, status: "DISMISSED" }} />,
    );

    await userEvent.click(screen.getByRole("button", { name: /restore/i }));

    const [, options] = vi.mocked(toast).mock.calls[0];
    await (options!.action as Action).onClick({} as never);

    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "FILTERED");
  });

  it("undoes a dismissal back to the status the server reports the article held", async () => {
    vi.mocked(dismissArticle).mockResolvedValueOnce("READ_LATER");
    render(<DismissButton article={unreadArticle} />);

    await userEvent.click(screen.getByRole("button", { name: /dismiss/i }));

    const [, options] = vi.mocked(toast).mock.calls[0];
    await (options!.action as Action).onClick({} as never);

    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "READ_LATER");
  });
});
