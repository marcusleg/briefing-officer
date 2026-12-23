import {
  dismissArticle,
  markArticleAsReadLater,
  markArticleAsUnread,
  starArticle,
  undoArticleStatusChange,
  unstarArticle,
} from "@/app/feed/article-actions";
import ArticleList from "@/components/article/article-list";
import DismissButton from "@/components/article/dismiss-button";
import {
  readNowLink,
  triage,
  type TriageAction,
  triageActionFor,
  type TriageChoice,
} from "@/components/article/triage";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Action, toast } from "sonner";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cardArticle } from "../../helpers/cardArticle";
import { drag, stubTouchScreen } from "../../helpers/swipe";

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

const SERVER_ACTIONS = [
  dismissArticle,
  markArticleAsReadLater,
  markArticleAsUnread,
  starArticle,
  unstarArticle,
  undoArticleStatusChange,
];

const open = vi.spyOn(window, "open");

beforeAll(stubTouchScreen);

// The server reports the status each article held, which is never the one the
// page shows in these tests: the page may be stale, and Undo goes by the
// server.
beforeEach(() => {
  vi.mocked(dismissArticle).mockResolvedValue("READ_LATER");
  vi.mocked(markArticleAsReadLater).mockResolvedValue("DISMISSED");
  vi.mocked(markArticleAsUnread).mockResolvedValue("FILTERED");
  vi.mocked(starArticle).mockResolvedValue(undefined);
  vi.mocked(unstarArticle).mockResolvedValue(undefined);
  vi.mocked(undoArticleStatusChange).mockResolvedValue(undefined);
  open.mockReturnValue(null);
});

afterEach(() => {
  vi.resetAllMocks();
});

const TITLE = "Kernel drops strncpy";
const LINK = "https://example.com/strncpy";

const article = (overrides: Partial<CardArticle> = {}) =>
  cardArticle({ id: 1, title: TITLE, link: LINK, ...overrides });

const unread = article();
const savedForLater = article({ status: "READ_LATER" });
const dismissed = article({ status: "DISMISSED" });
const filtered = article({ status: "FILTERED" });
const starred = article({ starred: true });

type ServerCall = [action: (...args: never[]) => unknown, ...args: unknown[]];

/** What each action that changes an article does, whatever input chose it. */
const EFFECTS: Record<
  Exclude<TriageAction, "readNow">,
  { call: ServerCall; toast: string; undo: ServerCall; error: string }
> = {
  dismiss: {
    call: [dismissArticle, 1],
    toast: "Article dismissed",
    undo: [undoArticleStatusChange, 1, "READ_LATER"],
    error: "An error occurred dismissing the article.",
  },
  restore: {
    call: [markArticleAsUnread, 1],
    toast: "Article restored to your inbox",
    undo: [undoArticleStatusChange, 1, "FILTERED"],
    error: "An error occurred restoring the article.",
  },
  saveForLater: {
    call: [markArticleAsReadLater, 1],
    toast: "Article Added To Read Later",
    undo: [undoArticleStatusChange, 1, "DISMISSED"],
    error: "An error occurred saving the article for later.",
  },
  removeFromReadLater: {
    call: [markArticleAsUnread, 1],
    toast: "Article Removed From Read Later",
    undo: [undoArticleStatusChange, 1, "FILTERED"],
    error: "An error occurred removing the article from Read Later.",
  },
  star: {
    call: [starArticle, 1],
    toast: "Article Starred",
    undo: [unstarArticle, 1],
    error: "An error occurred starring the article.",
  },
  unstar: {
    call: [unstarArticle, 1],
    toast: "Article Unstarred",
    undo: [starArticle, 1],
    error: "An error occurred unstarring the article.",
  },
};

/** The calls the server got, as `[action, ...arguments]`, in any order. */
const serverCalls = () =>
  SERVER_ACTIONS.flatMap((action) =>
    vi.mocked(action).mock.calls.map((args) => [action, ...args]),
  );

/**
 * Expects exactly the action's server call and its toast naming the article,
 * and that the toast's Undo makes exactly the action's undo call.
 */
const expectEffectsOf = async (action: keyof typeof EFFECTS) => {
  const effects = EFFECTS[action];
  await waitFor(() => expect(toast).toHaveBeenCalledOnce());
  expect(serverCalls()).toEqual([effects.call]);
  expect(toast.error).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();

  const [title, options] = vi.mocked(toast).mock.calls[0];
  expect(title).toBe(effects.toast);
  const description = render(<>{options!.description as React.ReactNode}</>);
  expect(within(description.container).getByText(TITLE)).toBeInTheDocument();
  description.unmount();

  const undo = options!.action as Action;
  expect(undo.label).toBe("Undo");
  await undo.onClick({} as never);
  expect(serverCalls()).toHaveLength(2);
  expect(serverCalls()).toContainEqual(effects.undo);
};

const expectSourceOpened = () => {
  expect(open).toHaveBeenCalledExactlyOnceWith(
    LINK,
    "_blank",
    "noopener,noreferrer",
  );
  expect(serverCalls()).toEqual([]);
  expect(toast).not.toHaveBeenCalled();
};

describe("triageActionFor", () => {
  it.each([
    ["dismissOrRestore", "an unread", unread, "dismiss"],
    ["dismissOrRestore", "a Read Later", savedForLater, "dismiss"],
    ["dismissOrRestore", "a dismissed", dismissed, "restore"],
    ["dismissOrRestore", "a filtered", filtered, "restore"],
    ["toggleReadLater", "an unread", unread, "saveForLater"],
    ["toggleReadLater", "a dismissed", dismissed, "saveForLater"],
    ["toggleReadLater", "a filtered", filtered, "saveForLater"],
    ["toggleReadLater", "a Read Later", savedForLater, "removeFromReadLater"],
    ["saveForLater", "an unread", unread, "saveForLater"],
    ["saveForLater", "a dismissed", dismissed, "saveForLater"],
    ["saveForLater", "a Read Later", savedForLater, null],
    ["toggleStar", "an unstarred", unread, "star"],
    ["toggleStar", "a starred", starred, "unstar"],
    ["readNow", "an unread", unread, "readNow"],
    ["readNow", "a dismissed", dismissed, "readNow"],
  ] as const)("%s on %s article is %s", (choice, _state, article, action) => {
    expect(triageActionFor(article, choice)).toBe(action);
  });
});

describe("triage", () => {
  /** A choice and an article for each action that changes an article. */
  const CHOICES: [keyof typeof EFFECTS, TriageChoice, CardArticle][] = [
    ["dismiss", "dismissOrRestore", unread],
    ["restore", "dismissOrRestore", dismissed],
    ["saveForLater", "toggleReadLater", unread],
    ["saveForLater", "saveForLater", dismissed],
    ["removeFromReadLater", "toggleReadLater", savedForLater],
    ["star", "toggleStar", unread],
    ["unstar", "toggleStar", starred],
  ];

  it.each(CHOICES)(
    "carries out %s for %s: the server call, the toast and its Undo",
    async (action, choice, article) => {
      expect(await triage(article, choice)).toBe(action);

      await expectEffectsOf(action);
    },
  );

  it.each(CHOICES)(
    "shows an error toast when the server refuses %s for %s",
    async (action, choice, article) => {
      const [refused] = EFFECTS[action].call;
      vi.mocked(refused).mockRejectedValue(new Error("refused"));

      expect(await triage(article, choice)).toBeNull();

      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        EFFECTS[action].error,
      );
      expect(toast).not.toHaveBeenCalled();
    },
  );

  it("shows an error toast when the server refuses an Undo", async () => {
    vi.mocked(undoArticleStatusChange).mockRejectedValue(new Error("refused"));
    await triage(unread, "dismissOrRestore");

    const [, options] = vi.mocked(toast).mock.calls[0];
    await (options!.action as Action).onClick({} as never);

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "An error occurred undoing the change.",
    );
  });

  it("leaves an article already in Read Later alone when asked to save it", async () => {
    expect(await triage(savedForLater, "saveForLater")).toBeNull();

    expect(serverCalls()).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("opens the source in a new tab without a referrer or an opener for Read Now", async () => {
    const reading = triage(unread, "readNow");

    // Opened before anything is awaited, while the key press or tap that
    // asked for it still counts as the reader's.
    expectSourceOpened();
    expect(await reading).toBe("readNow");
  });

  it("describes a Read Now link that opens the source the same way", () => {
    expect(readNowLink(unread)).toEqual({
      href: LINK,
      target: "_blank",
      rel: "noopener noreferrer",
    });
  });
});

describe("the inputs", () => {
  const list = (shown: CardArticle) =>
    render(<ArticleList articles={[shown]} />);

  /** The card renders its buttons once per layout; CSS shows one of them. */
  const button = (name: string) => screen.getAllByRole("button", { name })[0];

  const click = (name: string) => () => userEvent.click(button(name));
  const press = (key: string) => () => userEvent.keyboard(`n${key}`);
  const swipe = (dx: number) => async () => drag(screen.getByText(TITLE), dx);

  it.each([
    ["dismiss", "the Dismiss button", unread, click("Dismiss")],
    ["dismiss", "m", unread, press("m")],
    ["dismiss", "a swipe left", unread, swipe(-200)],
    ["dismiss", "m in Read Later", savedForLater, press("m")],
    ["restore", "the Restore button", dismissed, click("Restore")],
    ["restore", "m", dismissed, press("m")],
    ["restore", "a swipe left", dismissed, swipe(-200)],
    ["restore", "m on a filtered article", filtered, press("m")],
    ["saveForLater", "the Read Later button", unread, click("Read Later")],
    ["saveForLater", "l", unread, press("l")],
    ["saveForLater", "l on a dismissed article", dismissed, press("l")],
    [
      "removeFromReadLater",
      "the Read Later button",
      savedForLater,
      click("Remove from Read Later"),
    ],
    ["star", "the Star button", unread, click("Star")],
    ["unstar", "the Star button", starred, click("Unstar")],
  ] as const)(
    "%s from %s: the same server call, toast and Undo",
    async (action, _input, shown, act) => {
      list(shown);

      await act();

      await expectEffectsOf(action);
    },
  );

  it("l never takes an article out of Read Later", async () => {
    list(savedForLater);

    await userEvent.keyboard("nl");

    expect(serverCalls()).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("the keys do nothing with no article selected", async () => {
    list(unread);

    await userEvent.keyboard("mlv");

    expect(serverCalls()).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });

  describe("Read Now", () => {
    it("the Read button is a link that opens the source in a new tab without a referrer or an opener", () => {
      list(unread);

      const [link] = screen.getAllByRole("link", { name: "Read" });

      expect(link).toHaveAttribute("href", LINK);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });

    it.each([
      ["v", press("v")],
      ["a swipe right", swipe(200)],
    ])("%s opens the source the same way", async (_input, act) => {
      list(unread);

      await act();

      await waitFor(() => expect(open).toHaveBeenCalled());
      expectSourceOpened();
    });
  });

  describe("when the server refuses", () => {
    beforeEach(() => {
      vi.mocked(dismissArticle).mockRejectedValueOnce(new Error("refused"));
    });

    const expectErrorToast = () =>
      waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(
          EFFECTS.dismiss.error,
        ),
      );

    it("the button shows an error toast and can be pressed again", async () => {
      list(unread);

      await userEvent.click(button("Dismiss"));

      await expectErrorToast();
      expect(toast).not.toHaveBeenCalled();
      expect(button("Dismiss")).toBeEnabled();

      await userEvent.click(button("Dismiss"));

      expect(dismissArticle).toHaveBeenCalledTimes(2);
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        EFFECTS.dismiss.toast,
        expect.anything(),
      );
    });

    it.each([
      ["the hotkey", press("m")],
      ["the swipe", swipe(-200)],
    ])("%s shows an error toast", async (_input, act) => {
      list(unread);

      await act();

      await expectErrorToast();
      expect(toast).not.toHaveBeenCalled();
    });
  });

  describe("the Dismiss button's onAfterDismiss", () => {
    const pressed = async (shown: CardArticle) => {
      const onAfterDismiss = vi.fn();
      render(<DismissButton article={shown} onAfterDismiss={onAfterDismiss} />);
      await userEvent.click(screen.getByRole("button"));
      return onAfterDismiss;
    };

    it("is called once the article is dismissed", async () => {
      expect(await pressed(unread)).toHaveBeenCalledOnce();
    });

    it("is not called for a restore", async () => {
      expect(await pressed(dismissed)).not.toHaveBeenCalled();
      expect(markArticleAsUnread).toHaveBeenCalledWith(1);
    });

    it("is not called when the server refuses the dismissal", async () => {
      vi.mocked(dismissArticle).mockRejectedValueOnce(new Error("refused"));

      expect(await pressed(unread)).not.toHaveBeenCalled();
    });
  });
});
