import {
  dismissArticle,
  markArticleAsUnread,
} from "@/app/feed/article-actions";
import ArticleList from "@/components/article/article-list";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/app/feed/article-actions", () => ({
  dismissArticle: vi.fn().mockResolvedValue("UNREAD"),
  markArticleAsReadLater: vi.fn().mockResolvedValue("UNREAD"),
  markArticleAsNotInteresting: vi.fn().mockResolvedValue("UNREAD"),
  markArticleAsUnread: vi.fn().mockResolvedValue("DISMISSED"),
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
    ({ width: 400, height: 300 }) as DOMRect;
});

afterEach(() => {
  vi.clearAllMocks();
});

type Status = "UNREAD" | "READ_LATER" | "DISMISSED";

const article = (id: number, status: Status = "UNREAD") =>
  ({
    id,
    title: `Article ${id}`,
    link: `https://example.com/${id}`,
    commentsLink: null,
    publicationDate: new Date("2026-09-01T00:00:00Z"),
    status,
    starred: false,
    filterReason: null,
    feedId: 1,
    feed: { id: 1, title: "Feed" },
    lead: { text: `Lead ${id}` },
    scrape: { textContent: "body", author: "" },
  }) as unknown as ListedArticle;

const cardOf = (id: number) =>
  screen
    .getByText(`Lead ${id}`)
    .closest<HTMLElement>('[data-testid="swipeable-card"]')!;

/** Drags the target by `dx` sideways with a finger, or another pointer. */
const drag = (target: Element, dx: number, pointerType = "touch") => {
  const at = (x: number) => ({ clientX: x, clientY: 300, pointerType });
  fireEvent.pointerDown(target, { ...at(200), button: 0 });
  fireEvent.pointerMove(target, at(200 + dx / 2));
  fireEvent.pointerMove(target, at(200 + dx));
  fireEvent.pointerUp(target, at(200 + dx));
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

describe("ArticleList swipes", () => {
  it("dismisses on a swipe left and closes the gap once the article is gone", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2)]} />,
    );

    drag(screen.getByText("Lead 1"), -200);

    expect(dismissArticle).toHaveBeenCalledWith(1);
    expect(cardOf(1).style.transform).toMatch(/^translate3d\(-/);

    rerender(<ArticleList articles={[article(2)]} />);
    // The card holds its place while it closes the gap.
    expect(screen.getByText("Lead 1")).toBeInTheDocument();
    await waitFor(() => expect(cardOf(1).style.height).toBe("0px"));

    await waitFor(() => expect(screen.queryByText("Lead 1")).toBeNull());
    expect(screen.getByText("Lead 2")).toBeInTheDocument();
  });

  it("restores a dismissed article on a swipe left, naming it on the stamp", async () => {
    render(<ArticleList articles={[article(1, "DISMISSED")]} />);
    const lead = screen.getByText("Lead 1");

    const at = (x: number) => ({ clientX: x, clientY: 300 });
    fireEvent.pointerDown(lead, { ...at(200), button: 0 });
    fireEvent.pointerMove(lead, at(50));
    expect(
      await within(screen.getByTestId("swipe-stamp")).findByText("Restore"),
    ).toBeInTheDocument();
    fireEvent.pointerUp(lead, at(50));

    expect(markArticleAsUnread).toHaveBeenCalledWith(1);
    expect(dismissArticle).not.toHaveBeenCalled();
  });

  it("brings the card back with its new status when the list still lists it", async () => {
    const { rerender } = render(<ArticleList articles={[article(1)]} />);

    drag(screen.getByText("Lead 1"), -200);
    await settle();
    rerender(<ArticleList articles={[article(1, "DISMISSED")]} />);

    await waitFor(() => expect(cardOf(1).style.transform).toBe(""));
    expect(cardOf(1).style.height).toBe("");
  });

  it("brings the card back and says so when dismissing fails", async () => {
    vi.mocked(dismissArticle).mockRejectedValueOnce(new Error("offline"));
    render(<ArticleList articles={[article(1)]} />);

    drag(screen.getByText("Lead 1"), -200);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "An error occurred dismissing the article.",
      ),
    );
    expect(cardOf(1).style.transform).toBe("");
  });

  it("opens the source on a swipe right, flies the card off and brings it back", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<ArticleList articles={[article(1)]} />);

    drag(screen.getByText("Lead 1"), 200);

    expect(open).toHaveBeenCalledWith(
      "https://example.com/1",
      "_blank",
      "noopener,noreferrer",
    );
    expect(cardOf(1).style.transform).toMatch(/^translate3d\(\d/);
    await waitFor(() => expect(cardOf(1).style.transform).toBe(""));
    expect(cardOf(1).style.height).toBe("");
    expect(dismissArticle).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("keeps the page from scrolling to its anchor while a card closes its gap", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2)]} />,
    );

    drag(screen.getByText("Lead 1"), -200);
    rerender(<ArticleList articles={[article(2)]} />);
    await waitFor(() => expect(cardOf(1).style.height).toBe("0px"));
    expect(document.body.style.overflowAnchor).toBe("none");

    await waitFor(() => expect(screen.queryByText("Lead 1")).toBeNull());
    expect(document.body.style.overflowAnchor).toBe("");
  });

  it("never swipes with a mouse", async () => {
    render(<ArticleList articles={[article(1)]} />);

    drag(screen.getByText("Lead 1"), -200, "mouse");
    await settle();

    expect(dismissArticle).not.toHaveBeenCalled();
    expect(cardOf(1).style.transform).toBe("");
  });

  it("springs back from a short drag", async () => {
    render(<ArticleList articles={[article(1)]} />);

    drag(screen.getByText("Lead 1"), -20);
    await settle();

    expect(dismissArticle).not.toHaveBeenCalled();
    expect(cardOf(1).style.transform).toBe("");
  });

  it("keeps the pointer uncaptured on a tap, so its click selects the card", () => {
    render(<ArticleList articles={[article(1)]} />);
    const lead = screen.getByText("Lead 1");

    fireEvent.pointerDown(lead, { clientX: 200, clientY: 300, button: 0 });
    fireEvent.pointerMove(lead, { clientX: 203, clientY: 302 });
    fireEvent.pointerUp(lead, { clientX: 203, clientY: 302 });
    fireEvent.click(lead);

    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
    expect(lead.closest('[data-slot="card"]')).toHaveClass("border-primary");
  });

  it("keeps a swiped card's place when the card above it closed its gap first", async () => {
    let finishSecond: (status: string) => void = () => {};
    vi.mocked(dismissArticle)
      .mockResolvedValueOnce("UNREAD")
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishSecond = resolve;
        }) as never,
      );
    const { rerender } = render(
      <ArticleList articles={[article(0), article(1), article(2)]} />,
    );

    drag(screen.getByText("Lead 1"), -200);
    drag(screen.getByText("Lead 2"), -200);
    rerender(<ArticleList articles={[article(0)]} />);
    await waitFor(() => expect(screen.queryByText("Lead 1")).toBeNull());

    const leads = screen
      .getAllByText(/^Lead \d$/)
      .map((lead) => lead.textContent);
    expect(leads).toEqual(["Lead 0", "Lead 2"]);

    finishSecond("UNREAD");
    await waitFor(() => expect(screen.queryByText("Lead 2")).toBeNull());
  });

  it("puts cards swiped up the list back in order when one refresh drops them", () => {
    vi.mocked(dismissArticle)
      .mockReturnValueOnce(new Promise(() => {}))
      .mockReturnValueOnce(new Promise(() => {}));
    const { rerender } = render(
      <ArticleList
        articles={[article(0), article(1), article(2), article(3)]}
      />,
    );

    drag(screen.getByText("Lead 1"), -200);
    drag(screen.getByText("Lead 0"), -200);
    rerender(<ArticleList articles={[article(2), article(3)]} />);

    const leads = screen
      .getAllByText(/^Lead \d$/)
      .map((lead) => lead.textContent);
    expect(leads).toEqual(["Lead 0", "Lead 1", "Lead 2", "Lead 3"]);
  });

  it("keeps the Read Later heading above a Read Later card swiped away", () => {
    vi.mocked(dismissArticle).mockReturnValueOnce(new Promise(() => {}));
    const heading = <h2>Read Later</h2>;
    const { rerender } = render(
      <ArticleList
        articles={[
          article(1),
          article(2, "READ_LATER"),
          article(3, "READ_LATER"),
        ]}
        readLaterHeading={heading}
      />,
    );

    drag(screen.getByText("Lead 2"), -200);
    rerender(
      <ArticleList
        articles={[article(1), article(3, "READ_LATER")]}
        readLaterHeading={heading}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Read Later" }).nextElementSibling,
    ).toBe(cardOf(2));
  });

  it("brings a card back whole when an Undo lists its article while it closes the gap", async () => {
    const { rerender } = render(
      <ArticleList articles={[article(1), article(2)]} />,
    );

    drag(screen.getByText("Lead 1"), -200);
    rerender(<ArticleList articles={[article(2)]} />);
    await waitFor(() => expect(cardOf(1).style.height).toBe("0px"));
    rerender(<ArticleList articles={[article(1), article(2)]} />);

    await waitFor(() => expect(cardOf(1).style.transform).toBe(""));
    expect(cardOf(1).style.height).toBe("");
    expect(cardOf(1).style.marginBottom).toBe("");
    await settle();
    expect(screen.getByText("Lead 1")).toBeInTheDocument();
  });
});
