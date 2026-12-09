import { addFeedFilter } from "@/app/feed/actions";
import {
  dismissArticle,
  markArticleAsNotInteresting,
  markArticleAsReadLater,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import TriageCards from "@/app/feed/triage-mode/triage-cards";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn().mockResolvedValue("UNREAD"),
  markArticleAsReadLater: vi.fn().mockResolvedValue("UNREAD"),
  markArticleAsNotInteresting: vi.fn().mockResolvedValue("UNREAD"),
  markArticleAsUnread: vi.fn().mockResolvedValue("UNREAD"),
  undoArticleStatusChange: vi.fn().mockResolvedValue(undefined),
  starArticle: vi.fn().mockResolvedValue(undefined),
  unstarArticle: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/app/feed/actions", () => ({
  addFeedFilter: vi.fn().mockResolvedValue(undefined),
  removeFeedFilter: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/ai/services/filterSuggestionService", () => ({
  suggestFilterKeywords: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn() }),
}));

/** jsdom has no PointerEvent; React reads only these fields of one. */
class PointerEventStub extends MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "touch";
    this.isPrimary = init.isPrimary ?? true;
  }
}

beforeAll(() => {
  globalThis.PointerEvent = PointerEventStub as typeof PointerEvent;
  Element.prototype.setPointerCapture = vi.fn();
  // A phone-sized card: a swipe commits past 120 px.
  Element.prototype.getBoundingClientRect = () =>
    ({ width: 400, height: 500 }) as DOMRect;
});

afterEach(() => {
  vi.clearAllMocks();
});

const article = (id: number, title: string) =>
  ({
    id,
    title,
    link: `https://example.com/${id}`,
    commentsLink: null,
    publicationDate: new Date("2026-09-01T00:00:00Z"),
    status: "UNREAD",
    starred: false,
    filterReason: null,
    feedId: 1,
    feed: { id: 1, title: "Feed" },
    lead: { text: `Lead of ${title}` },
    scrape: { textContent: "body", author: "" },
  }) as unknown as ListedArticle;

const first = article(1, "First article");
const second = article(2, "Second article");

const topCard = () => screen.getByTestId("triage-card");

/** Drags the target by `dx` sideways and `dy` down, then lets go. */
const drag = (target: Element, dx: number, dy = 0) => {
  fireEvent.pointerDown(target, { clientX: 200, clientY: 300, button: 0 });
  fireEvent.pointerMove(target, {
    clientX: 200 + dx / 2,
    clientY: 300 + dy / 2,
  });
  fireEvent.pointerMove(target, { clientX: 200 + dx, clientY: 300 + dy });
  fireEvent.pointerUp(target, { clientX: 200 + dx, clientY: 300 + dy });
};

/** Clicks Undo on the toast with this title. */
const undoFromToast = async (title: string) => {
  const call = vi.mocked(toast).mock.calls.find(([shown]) => shown === title);
  const action = call?.[1]?.action as
    { onClick: (event: never) => unknown } | undefined;
  expect(action).toBeDefined();
  await action?.onClick(undefined as never);
};

const showsOnTop = (title: string) =>
  waitFor(() => expect(topCard()).toHaveTextContent(title));

describe("TriageCards", () => {
  it("shows the newest unread article on top, with no count", () => {
    render(<TriageCards articles={[first, second]} />);

    expect(topCard()).toHaveTextContent("First article");
    expect(screen.queryByText(/\b2\b/)).toBeNull();
  });

  it("dismisses the top card on a swipe left and shows the next", async () => {
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), -200);
    // The card takes off before anything that could hold it up.
    expect(topCard().style.transform).toMatch(/^translate3d\(-/);
    expect(dismissArticle).not.toHaveBeenCalled();

    await showsOnTop("Second article");
    expect(dismissArticle).toHaveBeenCalledWith(1);
  });

  it("saves the top card for later on a swipe up", async () => {
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), 0, -200);

    await showsOnTop("Second article");
    expect(markArticleAsReadLater).toHaveBeenCalledWith(1);
  });

  it("opens the source on a swipe right and keeps the card on top", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), 200);
    expect(topCard().style.transform).toMatch(/^translate3d\(\d/);
    // Opening a tab stalls the page, so it waits until the card is gone.
    expect(open).not.toHaveBeenCalled();
    await waitFor(() => expect(topCard().style.transform).toBe(""));

    expect(open).toHaveBeenCalledWith(
      "https://example.com/1",
      "_blank",
      "noopener,noreferrer",
    );
    expect(topCard()).toHaveTextContent("First article");
    expect(topCard().style.transform).toBe("");
    expect(dismissArticle).not.toHaveBeenCalled();
    expect(markArticleAsReadLater).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("names the aimed swipe on a stamp off the card", async () => {
    render(<TriageCards articles={[first, second]} />);
    const lead = screen.getByText("Lead of First article");

    fireEvent.pointerDown(lead, { clientX: 200, clientY: 300, button: 0 });
    fireEvent.pointerMove(lead, { clientX: 400, clientY: 300 });

    const stamp = await screen.findByText("Read Now");
    expect(topCard()).not.toContainElement(stamp);

    fireEvent.pointerMove(lead, { clientX: 200, clientY: 100 });
    expect(await screen.findByText("Read Later")).toBe(stamp);
    fireEvent.pointerCancel(lead);
  });

  it("hides the stamp once a swipe down drops the card", async () => {
    render(<TriageCards articles={[first, second]} />);
    const lead = screen.getByText("Lead of First article");
    const stamp = screen.getByTestId("swipe-stamp");

    fireEvent.pointerDown(lead, { clientX: 200, clientY: 300, button: 0 });
    fireEvent.pointerMove(lead, { clientX: 200, clientY: 500 });
    await within(stamp).findByText("Not Interested");
    expect(stamp.style.opacity).not.toBe("0");
    fireEvent.pointerUp(lead, { clientX: 200, clientY: 500 });

    expect(stamp.style.opacity).toBe("0");
  });

  it("springs back from a short, slow drag", async () => {
    render(<TriageCards articles={[first, second]} />);
    const lead = screen.getByText("Lead of First article");

    fireEvent.pointerDown(lead, { clientX: 200, clientY: 300, button: 0 });
    fireEvent.pointerUp(lead, { clientX: 220, clientY: 300 });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(topCard()).toHaveTextContent("First article");
    expect(dismissArticle).not.toHaveBeenCalled();
    expect(markArticleAsReadLater).not.toHaveBeenCalled();
  });

  it("takes a mouse's pointer on the press, so a quick drag off the card still ends", () => {
    render(<TriageCards articles={[first, second]} />);

    fireEvent.pointerDown(screen.getByText("Lead of First article"), {
      clientX: 200,
      clientY: 300,
      button: 0,
      pointerType: "mouse",
    });

    expect(Element.prototype.setPointerCapture).toHaveBeenCalledTimes(1);
    fireEvent.pointerCancel(screen.getByText("Lead of First article"));
  });

  it("never starts a drag from a link on the card", async () => {
    render(<TriageCards articles={[first, second]} />);

    drag(within(topCard()).getByRole("link", { name: "Feed" }), -200);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(topCard()).toHaveTextContent("First article");
    expect(dismissArticle).not.toHaveBeenCalled();
  });

  it("moves on when the card's Dismiss button is pressed", async () => {
    render(<TriageCards articles={[first, second]} />);

    const [dismiss] = within(topCard()).getAllByRole("button", {
      name: "Dismiss",
    });
    await userEvent.click(dismiss);

    await showsOnTop("Second article");
    expect(dismissArticle).toHaveBeenCalledWith(1);
  });

  it("moves on when the card's Read Later button is pressed", async () => {
    render(<TriageCards articles={[first, second]} />);

    const [readLater] = within(topCard()).getAllByRole("button", {
      name: "Read Later",
    });
    await userEvent.click(readLater);

    await showsOnTop("Second article");
    expect(markArticleAsReadLater).toHaveBeenCalledWith(1);
  });

  it("moves on from Not Interested only once its popover closes", async () => {
    vi.mocked(suggestFilterKeywords).mockResolvedValue([]);
    const { rerender } = render(<TriageCards articles={[first, second]} />);

    const [notInterested] = within(topCard()).getAllByRole("button", {
      name: "Not interested",
    });
    await userEvent.click(notInterested);
    expect(markArticleAsNotInteresting).toHaveBeenCalledWith(1);

    // A refresh drops the filtered article while its popover is open.
    rerender(<TriageCards articles={[second]} />);
    const field = await screen.findByLabelText("Add a keyword");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(topCard()).toHaveTextContent("First article");

    // Dragging inside the popover does not move the card.
    drag(field, -200);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(topCard()).toHaveTextContent("First article");
    expect(dismissArticle).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");

    await showsOnTop("Second article");
  });

  it("drops the card on a swipe down and opens the suggestions over the next", async () => {
    vi.mocked(suggestFilterKeywords).mockResolvedValue(["device drivers"]);
    const { rerender } = render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), 0, 200);

    await waitFor(() =>
      expect(markArticleAsNotInteresting).toHaveBeenCalledWith(1),
    );
    const sheet = await waitFor(() => {
      const element = document.querySelector<HTMLElement>(
        '[data-slot="sheet-content"]',
      );
      expect(element).not.toBeNull();
      return element!;
    });
    await userEvent.click(
      await within(sheet).findByRole("button", { name: "device drivers" }),
    );
    expect(addFeedFilter).toHaveBeenCalledWith(
      1,
      "DISINTEREST",
      "device drivers",
    );

    // The card stays on the stack, out of sight, until the sheet closes.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(topCard()).toHaveTextContent("First article");
    expect(topCard().style.transform).toMatch(/^translate3d\(0px, [\d.]+px/);
    rerender(<TriageCards articles={[second]} />);

    await userEvent.keyboard("{Escape}");

    await showsOnTop("Second article");
    await undoFromToast("Marked as not interested");
    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "UNREAD");
    rerender(<TriageCards articles={[first, second]} />);
    expect(topCard()).toHaveTextContent("First article");
  });

  it("brings the card back on top with the sheet's Undo", async () => {
    vi.mocked(suggestFilterKeywords).mockResolvedValue(["device drivers"]);
    vi.mocked(markArticleAsNotInteresting).mockResolvedValueOnce("READ_LATER");
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), 0, 200);
    // Suggested once the server has reported the status Undo gives back.
    await screen.findByRole("button", { name: "device drivers" });
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));

    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "READ_LATER");
    expect(topCard()).toHaveTextContent("First article");
    expect(topCard().style.transform).toBe("");
    expect(toast).not.toHaveBeenCalled();

    // The card is back in play.
    drag(screen.getByText("Lead of First article"), -200);
    await showsOnTop("Second article");
  });

  it("brings the card back on top when marking it Not Interested fails", async () => {
    vi.mocked(markArticleAsNotInteresting).mockRejectedValueOnce(
      new Error("offline"),
    );
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), 0, 200);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(topCard()).toHaveTextContent("First article");
    expect(topCard().style.transform).toBe("");
  });

  it("keeps a late answer for one card out of the next card's sheet", async () => {
    let answerFirst: (keywords: string[]) => void = () => {};
    vi.mocked(suggestFilterKeywords)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerFirst = resolve;
        }),
      )
      .mockResolvedValueOnce(["second keyword"]);
    const third = article(3, "Third article");
    render(<TriageCards articles={[first, second, third]} />);

    drag(screen.getByText("Lead of First article"), 0, 200);
    await screen.findByLabelText("Add a keyword");
    await userEvent.keyboard("{Escape}");
    await showsOnTop("Second article");

    drag(screen.getByText("Lead of Second article"), 0, 200);
    await screen.findByRole("button", { name: "second keyword" });
    answerFirst(["first keyword"]);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.queryByRole("button", { name: "first keyword" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "second keyword" }),
    ).toBeInTheDocument();
  });

  it("brings the card back on top when marking it fails after its sheet closed", async () => {
    vi.mocked(suggestFilterKeywords).mockResolvedValue([]);
    let fail: (error: Error) => void = () => {};
    vi.mocked(markArticleAsNotInteresting).mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), 0, 200);
    await screen.findByLabelText("Add a keyword");
    await userEvent.keyboard("{Escape}");
    await showsOnTop("Second article");
    fail(new Error("offline"));

    await showsOnTop("First article");
    expect(toast.error).toHaveBeenCalled();
  });

  it("brings a swiped card back on top when an Undo puts it back", async () => {
    const third = article(3, "Third article");
    const { rerender } = render(
      <TriageCards articles={[first, second, third]} />,
    );

    drag(screen.getByText("Lead of First article"), -200);
    await showsOnTop("Second article");
    rerender(<TriageCards articles={[second, third]} />);

    // The reader moves on, then undoes the first swipe.
    drag(screen.getByText("Lead of Second article"), 0, -200);
    await showsOnTop("Third article");
    rerender(<TriageCards articles={[third]} />);
    rerender(<TriageCards articles={[first, third]} />);

    expect(topCard()).toHaveTextContent("First article");
    const upcoming = screen
      .getByText("Lead of Third article")
      .closest("[inert]");
    expect(upcoming).not.toBeNull();
  });

  it("offers an Undo on a swipe that brings the card back on top", async () => {
    const { rerender } = render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), -200);
    await showsOnTop("Second article");
    rerender(<TriageCards articles={[second]} />);

    await undoFromToast("Article dismissed");
    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "UNREAD");
    rerender(<TriageCards articles={[first, second]} />);

    expect(topCard()).toHaveTextContent("First article");
  });

  it("brings a card back on top when its button's triage is undone", async () => {
    const { rerender } = render(<TriageCards articles={[first, second]} />);

    const [readLater] = within(topCard()).getAllByRole("button", {
      name: "Read Later",
    });
    await userEvent.click(readLater);
    rerender(<TriageCards articles={[second]} />);
    await showsOnTop("Second article");

    rerender(<TriageCards articles={[first, second]} />);

    expect(topCard()).toHaveTextContent("First article");
  });

  it("offers an Undo for Not Interested that brings the card back on top", async () => {
    vi.mocked(suggestFilterKeywords).mockResolvedValue([]);
    const { rerender } = render(<TriageCards articles={[first, second]} />);

    const [notInterested] = within(topCard()).getAllByRole("button", {
      name: "Not interested",
    });
    await userEvent.click(notInterested);
    await screen.findByLabelText("Add a keyword");
    rerender(<TriageCards articles={[second]} />);
    await userEvent.keyboard("{Escape}");
    await showsOnTop("Second article");

    await undoFromToast("Marked as not interested");
    expect(undoArticleStatusChange).toHaveBeenCalledWith(1, "UNREAD");
    rerender(<TriageCards articles={[first, second]} />);

    expect(topCard()).toHaveTextContent("First article");
  });

  it("brings the card back on top when triaging fails during its exit", async () => {
    vi.mocked(dismissArticle).mockRejectedValueOnce(new Error("offline"));
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), -200);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await showsOnTop("First article");
    expect(topCard().style.transform).toBe("");
  });

  it("brings the card back on top when triaging fails after its exit", async () => {
    let fail: (error: Error) => void = () => {};
    vi.mocked(dismissArticle).mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    render(<TriageCards articles={[first, second]} />);

    drag(screen.getByText("Lead of First article"), -200);
    await showsOnTop("Second article");
    fail(new Error("offline"));

    await showsOnTop("First article");
    expect(topCard().style.transform).toBe("");
    expect(toast.error).toHaveBeenCalled();
    const upcoming = screen
      .getByText("Lead of Second article")
      .closest("[inert]") as HTMLElement;
    expect(upcoming).not.toBeNull();
    await waitFor(() =>
      expect(upcoming.style.transform).toBe(
        "translate3d(0, 10px, 0) scale(0.96)",
      ),
    );
  });

  it("ends with the inbox's empty state", async () => {
    render(<TriageCards articles={[first]} />);

    drag(screen.getByText("Lead of First article"), -200);

    expect(await screen.findByText("All caught up!")).toBeInTheDocument();
  });
});
