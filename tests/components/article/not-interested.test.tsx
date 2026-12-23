import { addFeedFilter, removeFeedFilter } from "@/app/feed/actions";
import {
  markArticleAsNotInteresting,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import ArticleList from "@/components/article/article-list";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardArticle } from "../../helpers/cardArticle";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn(),
  markArticleAsReadLater: vi.fn(),
  markArticleAsUnread: vi.fn(),
  markArticleAsNotInteresting: vi.fn(),
  undoArticleStatusChange: vi.fn(),
  starArticle: vi.fn(),
  unstarArticle: vi.fn(),
}));

vi.mock("@/app/feed/actions", () => ({
  addFeedFilter: vi.fn(),
  removeFeedFilter: vi.fn(),
}));

vi.mock("@/lib/ai/services/filterSuggestionService", () => ({
  suggestFilterKeywords: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}));

const refresh = vi.fn();
const desktopWidth = window.innerWidth;

beforeEach(() => {
  vi.mocked(useRouter).mockReturnValue({
    push: vi.fn(),
    back: vi.fn(),
    refresh,
  } as unknown as ReturnType<typeof useRouter>);
  vi.mocked(markArticleAsNotInteresting).mockResolvedValue("UNREAD");
  vi.mocked(undoArticleStatusChange).mockResolvedValue(undefined);
  vi.mocked(addFeedFilter).mockResolvedValue(undefined);
  vi.mocked(removeFeedFilter).mockResolvedValue(undefined);
  vi.mocked(suggestFilterKeywords).mockResolvedValue([
    "USB driver development",
    "device drivers",
  ]);
});

afterEach(() => {
  window.innerWidth = desktopWidth;
  vi.resetAllMocks();
});

const article = cardArticle({ id: 1, feed: { id: 7, title: "Feed" } });

const list = (shown: CardArticle = article) =>
  render(<ArticleList articles={[shown]} />);

const PHONE = 375;

/**
 * The card renders its buttons once per layout, the phone's first, and CSS
 * shows one of them.
 */
const button = () => {
  const [phone, larger] = screen.getAllByRole("button", {
    name: "Not interested",
    hidden: true,
  });
  return window.innerWidth === PHONE ? phone : larger;
};

const pressButton = () => userEvent.click(button());
const pressX = () => userEvent.keyboard("nx");

const popover = () =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"]');
const sheet = () =>
  document.querySelector<HTMLElement>('[data-slot="sheet-content"]');

const chip = (name: string) => screen.findByRole("button", { name });
const keywordField = () => screen.getByLabelText("Add a keyword");

/** Expects the suggestions to be open with everything the reader can use. */
const expectSuggestionsIn = async (container: HTMLElement | null) => {
  expect(container).not.toBeNull();
  const suggestions = within(container!);
  expect(
    await suggestions.findByRole("button", { name: "USB driver development" }),
  ).toBeInTheDocument();
  expect(suggestions.getByLabelText("Add a keyword")).toBeInTheDocument();
  expect(suggestions.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  expect(
    suggestions.getByText(/applies to future articles/i),
  ).toBeInTheDocument();
};

const expectClosed = () =>
  waitFor(() =>
    expect(screen.queryByText("Marked as not interested")).toBeNull(),
  );

describe.each([
  ["the button", pressButton],
  ["x", pressX],
])("Not Interested from %s", (_input, choose) => {
  it("marks the article and opens the suggestions in a popover", async () => {
    list();

    await choose();

    expect(markArticleAsNotInteresting).toHaveBeenCalledExactlyOnceWith(1);
    await expectSuggestionsIn(popover());
    expect(sheet()).toBeNull();
  });

  it("marks the article and opens the suggestions in a bottom sheet on a phone", async () => {
    window.innerWidth = PHONE;
    list();

    await choose();

    expect(markArticleAsNotInteresting).toHaveBeenCalledExactlyOnceWith(1);
    await expectSuggestionsIn(sheet());
    expect(popover()).toBeNull();
  });

  it("refreshes the lists once the suggestions close, and not before", async () => {
    list();
    await choose();
    await userEvent.click(await chip("USB driver development"));
    await userEvent.click(
      screen.getByRole("button", { name: "Remove USB driver development" }),
    );
    expect(refresh).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    await expectClosed();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refreshes the lists once the sheet closes on a phone", async () => {
    window.innerWidth = PHONE;
    list();
    await choose();
    await chip("USB driver development");
    expect(refresh).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    await expectClosed();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("closes the suggestions when chosen again", async () => {
    list();
    await choose();
    await chip("USB driver development");

    // Nothing but the input itself: a second "n" would move the selection.
    await (choose === pressX ? userEvent.keyboard("x") : pressButton());

    await expectClosed();
    expect(refresh).toHaveBeenCalledOnce();
    expect(markArticleAsNotInteresting).toHaveBeenCalledOnce();
  });

  it("undoes to the status the server reports, and leaves the refresh to the undo", async () => {
    vi.mocked(markArticleAsNotInteresting).mockResolvedValue("DISMISSED");
    list();
    await choose();

    await userEvent.click(await chip("Undo"));

    expect(undoArticleStatusChange).toHaveBeenCalledExactlyOnceWith(
      1,
      "DISMISSED",
    );
    await expectClosed();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows an error toast and closes when the server refuses", async () => {
    vi.mocked(markArticleAsNotInteresting).mockRejectedValue(
      new Error("refused"),
    );
    list();

    await choose();

    await expectClosed();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "An error occurred marking the article as not interested.",
    );
    expect(suggestFilterKeywords).not.toHaveBeenCalled();
  });
});

describe("Not Interested", () => {
  /** Leaves the first marking unanswered; returns what makes it a refusal. */
  const refuseFirstMarkingLater = () => {
    let refuse = () => {};
    vi.mocked(markArticleAsNotInteresting).mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = () => reject(new Error("refused"));
      }),
    );
    return () => refuse();
  };

  const listTwo = () =>
    render(
      <ArticleList articles={[article, { ...article, id: 2, title: "Two" }]} />,
    );

  it("is not offered for a filtered article, from the button or x", async () => {
    list({ ...article, status: "FILTERED" });

    await pressX();

    expect(
      screen.queryAllByRole("button", { name: "Not interested" }),
    ).toHaveLength(0);
    expect(markArticleAsNotInteresting).not.toHaveBeenCalled();
  });

  it("does nothing for x with no article selected", async () => {
    list();

    await userEvent.keyboard("x");

    expect(markArticleAsNotInteresting).not.toHaveBeenCalled();
  });

  // Starred and Search still list a filtered article, so a live update shows
  // its new status under the open suggestions.
  it("keeps the suggestions open when the list shows the article filtered", async () => {
    const { rerender } = list();
    await pressButton();
    await chip("USB driver development");

    const filtered = { ...article, status: "FILTERED" as const };
    rerender(<ArticleList articles={[filtered]} />);

    await expectSuggestionsIn(popover());

    await userEvent.keyboard("{Escape}");

    await expectClosed();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("moves on to another article without a refresh that would drop it", async () => {
    listTwo();
    await pressX();
    await chip("USB driver development");

    await pressX();

    expect(markArticleAsNotInteresting).toHaveBeenLastCalledWith(2);
    await waitFor(() =>
      expect(screen.getAllByText("Marked as not interested")).toHaveLength(1),
    );
    expect(refresh).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    await expectClosed();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("leaves the suggestions of another article alone when a refusal arrives late", async () => {
    const refuse = refuseFirstMarkingLater();
    listTwo();
    await pressX();
    await pressX();

    refuse();

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    await expectSuggestionsIn(popover());
    expect(refresh).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    await expectClosed();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("keeps the suggestions of a later marking when an earlier one is refused", async () => {
    const refuse = refuseFirstMarkingLater();
    list();
    await pressX();
    await userEvent.keyboard("x");
    await expectClosed();
    await userEvent.keyboard("x");

    refuse();

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    await expectSuggestionsIn(popover());
  });

  it("undoes to the status held before the first marking on coming back to an article", async () => {
    vi.mocked(markArticleAsNotInteresting)
      .mockResolvedValueOnce("READ_LATER")
      .mockResolvedValueOnce("UNREAD")
      .mockResolvedValueOnce("FILTERED");
    listTwo();
    await pressX();
    await pressX();
    await userEvent.keyboard("px");
    expect(vi.mocked(markArticleAsNotInteresting).mock.calls).toEqual([
      [1],
      [2],
      [1],
    ]);

    await userEvent.click(await chip("Undo"));

    expect(undoArticleStatusChange).toHaveBeenCalledExactlyOnceWith(
      1,
      "READ_LATER",
    );
  });

  describe("on an article whose status changed on the page", () => {
    const savedForLater = { ...article, status: "READ_LATER" as const };

    /** Shows the article unread first, then in Read Later. */
    const listSaved = () => {
      const { rerender } = list();
      rerender(<ArticleList articles={[savedForLater]} />);
    };

    it("undoes at once to the status shown when the server has not answered", async () => {
      vi.mocked(markArticleAsNotInteresting).mockReturnValue(
        new Promise(() => {}),
      );
      listSaved();
      await pressButton();

      await userEvent.click(await chip("Undo"));

      expect(undoArticleStatusChange).toHaveBeenCalledExactlyOnceWith(
        1,
        "READ_LATER",
      );
      // The server runs actions in turn, so an Undo sent after this would wait
      // for the AI.
      expect(suggestFilterKeywords).not.toHaveBeenCalled();
      await expectClosed();
    });

    it("undoes to the status shown when the article was filtered elsewhere", async () => {
      vi.mocked(markArticleAsNotInteresting).mockResolvedValue("FILTERED");
      listSaved();
      await pressButton();
      await chip("USB driver development");

      await userEvent.click(await chip("Undo"));

      expect(undoArticleStatusChange).toHaveBeenCalledExactlyOnceWith(
        1,
        "READ_LATER",
      );
    });
  });

  it("undoes to the status held when the list shows the article filtered", async () => {
    vi.mocked(markArticleAsNotInteresting).mockResolvedValue("READ_LATER");
    const { rerender } = list();
    await pressButton();
    await chip("USB driver development");
    rerender(
      <ArticleList articles={[{ ...article, status: "FILTERED" as const }]} />,
    );

    await userEvent.click(await chip("Undo"));

    expect(undoArticleStatusChange).toHaveBeenCalledExactlyOnceWith(
      1,
      "READ_LATER",
    );
  });

  it("keeps the suggestions open when the server refuses the undo", async () => {
    vi.mocked(undoArticleStatusChange).mockRejectedValue(new Error("refused"));
    list();
    await pressButton();

    await userEvent.click(await chip("Undo"));

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "An error occurred undoing the change.",
    );
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  it("keeps Undo clear of the sheet's close button", async () => {
    window.innerWidth = PHONE;
    list();

    await pressButton();

    expect((await chip("Undo")).parentElement).toHaveClass("pr-8");
  });
});

describe("the keyword suggestions", () => {
  it("add a suggestion to the feed's disinterests and offer the rest", async () => {
    list();
    await pressButton();

    await userEvent.click(await chip("USB driver development"));

    expect(addFeedFilter).toHaveBeenCalledExactlyOnceWith(
      7,
      "DISINTEREST",
      "USB driver development",
    );
    expect(
      screen.queryByRole("button", { name: "USB driver development" }),
    ).toBeNull();
    expect(await chip("device drivers")).toBeInTheDocument();
    expect(keywordField()).toBeInTheDocument();
    expect(await chip("Undo")).toBeInTheDocument();
  });

  it("take a keyword back out of the feed's disinterests", async () => {
    list();
    await pressButton();
    await userEvent.click(await chip("device drivers"));

    await userEvent.click(await chip("Remove device drivers"));

    expect(removeFeedFilter).toHaveBeenCalledExactlyOnceWith(
      7,
      "DISINTEREST",
      "device drivers",
    );
    expect(await chip("device drivers")).toBeInTheDocument();
  });

  it("add a keyword the reader types", async () => {
    list();
    await pressButton();

    await userEvent.type(keywordField(), "quarterly earnings roundups{Enter}");

    expect(addFeedFilter).toHaveBeenCalledExactlyOnceWith(
      7,
      "DISINTEREST",
      "quarterly earnings roundups",
    );
  });

  it("take a typed keyword while suggestions are still generating", async () => {
    vi.mocked(suggestFilterKeywords).mockReturnValue(new Promise(() => {}));
    list();

    await pressButton();

    expect(keywordField()).toBeInTheDocument();
  });

  it("take a typed keyword when there are no suggestions", async () => {
    vi.mocked(suggestFilterKeywords).mockRejectedValue(new Error("no model"));
    list();

    await pressButton();

    expect(await screen.findByText(/no suggestions/i)).toBeInTheDocument();
    expect(keywordField()).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
