"use client";

import { addFeedFilter, removeFeedFilter } from "@/app/feed/actions";
import {
  dismissArticle,
  markArticleAsNotInteresting,
  markArticleAsReadLater,
  markArticleAsUnread,
  starArticle,
  undoArticleStatusChange,
  unstarArticle,
} from "@/app/feed/article-actions";
import type { ArticleStatus } from "@/generated/prisma/client";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import { isInInbox } from "@/lib/article";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

/**
 * Triage on the client. A button, a hotkey or a swipe says which choice the
 * reader made; this module does the rest: which action that is for the
 * article as it stands, the call to the server, the toast with its Undo, and
 * the error toast when the server refuses.
 *
 * {@link triage} carries out every choice but Not Interested, which keeps its
 * suggestions open so the reader can teach the feed's filter:
 * {@link useNotInterested}.
 */

/** What an article needs to be triaged. */
type Triageable = Pick<
  CardArticle,
  "id" | "title" | "link" | "status" | "starred"
>;

/** The actions each choice can turn out to be, by the article's state. */
interface ActionsOf {
  /** The Dismiss button, `m` and a swipe left. */
  dismissOrRestore: "dismiss" | "restore";
  /** The Read Later button. */
  toggleReadLater: "saveForLater" | "removeFromReadLater";
  /** `l`, which never removes: `null` for an article already saved. */
  saveForLater: "saveForLater" | null;
  /** The Star button. */
  toggleStar: "star" | "unstar";
  /** The Read button, `v` and a swipe right. */
  readNow: "readNow";
}

/** What the reader chose, whichever input they used. */
export type TriageChoice = keyof ActionsOf;

export type TriageAction = NonNullable<ActionsOf[TriageChoice]>;

const ACTION_FOR: {
  [Choice in TriageChoice]: (article: Triageable) => ActionsOf[Choice];
} = {
  dismissOrRestore: ({ status }) => (isInInbox(status) ? "dismiss" : "restore"),
  toggleReadLater: ({ status }) =>
    status === "READ_LATER" ? "removeFromReadLater" : "saveForLater",
  saveForLater: ({ status }) =>
    status === "READ_LATER" ? null : "saveForLater",
  toggleStar: ({ starred }) => (starred ? "unstar" : "star"),
  readNow: () => "readNow",
};

/**
 * The action a choice is for the article as it stands, which is what
 * {@link triage} would carry out: an input uses it to name that action
 * beforehand. `null` when the choice has nothing to do.
 */
export const triageActionFor = <Choice extends TriageChoice>(
  article: Triageable,
  choice: Choice,
): ActionsOf[Choice] => ACTION_FOR[choice](article);

/** What an action that changes the article on the server takes and says. */
interface Change {
  /** Changes the article on the server; resolves to what undoes the change. */
  run: (articleId: number) => Promise<() => Promise<void>>;
  /** The toast's title once the server has made the change. */
  done: string;
  /** The error toast's title when the server refuses. */
  failed: string;
}

/**
 * A status change is undone by handing the server back the status it reports
 * the article held, which a stale page may not show.
 */
const statusChange =
  (change: (articleId: number) => Promise<ArticleStatus>) =>
  async (articleId: number) => {
    const previous = await change(articleId);
    return () => undoArticleStatusChange(articleId, previous);
  };

const CHANGES: Record<Exclude<TriageAction, "readNow">, Change> = {
  dismiss: {
    run: statusChange(dismissArticle),
    done: "Article dismissed",
    failed: "An error occurred dismissing the article.",
  },
  restore: {
    run: statusChange(markArticleAsUnread),
    done: "Article restored to your inbox",
    failed: "An error occurred restoring the article.",
  },
  saveForLater: {
    run: statusChange(markArticleAsReadLater),
    done: "Article Added To Read Later",
    failed: "An error occurred saving the article for later.",
  },
  removeFromReadLater: {
    run: statusChange(markArticleAsUnread),
    done: "Article Removed From Read Later",
    failed: "An error occurred removing the article from Read Later.",
  },
  star: {
    run: async (articleId) => {
      await starArticle(articleId);
      return () => unstarArticle(articleId);
    },
    done: "Article Starred",
    failed: "An error occurred starring the article.",
  },
  unstar: {
    run: async (articleId) => {
      await unstarArticle(articleId);
      return () => starArticle(articleId);
    },
    done: "Article Unstarred",
    failed: "An error occurred unstarring the article.",
  },
};

/** Undoes a change and resolves to whether the server did. */
const undo = async (revert: () => Promise<void>) => {
  try {
    await revert();
    return true;
  } catch {
    toast.error("An error occurred undoing the change.");
    return false;
  }
};

/**
 * Read Now opens the source in a new tab that gets neither a referrer nor a
 * handle on this page. {@link readNowLink} says the same for a link.
 */
const readNow = (article: Pick<CardArticle, "link">) => {
  window.open(article.link, "_blank", "noopener,noreferrer");
};

/**
 * The attributes that make a link to the source Read Now. The Read button is
 * such a link, so the reader can also open it the browser's way, from its
 * context menu or with a middle click.
 */
export const readNowLink = (article: Pick<CardArticle, "link">) =>
  ({
    href: article.link,
    target: "_blank",
    rel: "noopener noreferrer",
  }) as const;

/** Carries out an action and resolves to whether it was carried out. */
const carryOut = async (article: Triageable, action: TriageAction) => {
  if (action === "readNow") {
    readNow(article);
    return true;
  }

  const { run, done, failed } = CHANGES[action];
  let revert: () => Promise<void>;
  try {
    revert = await run(article.id);
  } catch {
    toast.error(failed);
    return false;
  }

  toast(done, {
    description: <span className="italic">{article.title}</span>,
    action: { label: "Undo", onClick: () => undo(revert) },
  });
  return true;
};

/**
 * Carries out what the reader chose and tells them how it went: a toast with
 * an Undo once the server has made the change, an error toast when it
 * refuses. Read Now opens the source at once, before anything is awaited, so
 * the browser still ties the new tab to the reader's key press or tap.
 *
 * Resolves to the action carried out, or to `null` when there was nothing to
 * do or the server refused. Never rejects, so an input need not handle a
 * failure to stay usable.
 */
export const triage = async <Choice extends TriageChoice>(
  article: Triageable,
  choice: Choice,
): Promise<ActionsOf[Choice] | null> => {
  const action = triageActionFor(article, choice);
  if (action === null) return null;

  return (await carryOut(article, action)) ? action : null;
};

type KeywordSuggestions =
  | { status: "generating" }
  | { status: "ready"; suggestions: string[] }
  | { status: "unavailable" };

/** Not Interested on one article, and the keyword suggestions it opens. */
export interface NotInterested {
  /**
   * Whether to offer the button. A filtered article has nothing left to mark,
   * but keeps its button for as long as the suggestions are open.
   */
  offered: boolean;
  /** Whether the keyword suggestions are open. */
  open: boolean;
  suggestions: KeywordSuggestions;
  /** The keywords added to the feed's filter since the article was marked. */
  added: string[];
  /**
   * What the button and `x` do: marks the article Not Interested and opens the
   * suggestions or, when they are open, closes them. Never rejects.
   */
  choose: () => Promise<void>;
  /** Closes the suggestions; the article stays filtered. */
  close: () => void;
  /**
   * Gives the article back the status it held and closes the suggestions,
   * which stay open when the server refuses. The keywords added stay. Never
   * rejects.
   */
  undo: () => Promise<void>;
  /**
   * Makes `next` the keywords added, and the feed's filter follow. Rejects when
   * the server refuses, with `next` still in {@link added}.
   */
  changeKeywords: (next: string[]) => Promise<void>;
}

/** One opening of an article's suggestions. */
interface Opening {
  hide: () => void;
}

/** The suggestions open now, whichever article's they are. */
let current: Opening | null = null;

/** Hides an opening's suggestions; returns whether they were still open. */
const hide = (opening: Opening | null) => {
  if (opening === null || opening !== current) return false;
  current = null;
  opening.hide();
  return true;
};

/**
 * Not Interested for the article a card or a page shows. Call it once there
 * and hand the result to every input, so they share one set of suggestions.
 *
 * When the article lists refresh: not when the article is marked, nor when a
 * keyword is added or removed, but once the suggestions close. A refresh drops
 * the filtered article from the inbox, and its card would take the open
 * suggestions with it. The server actions behind these steps therefore
 * revalidate nothing, and closing refreshes instead. Undo is the exception: its
 * server action revalidates the lists, so it closes the suggestions without
 * another refresh.
 *
 * Only one article's suggestions are open at a time. A click outside them has
 * closed them already, but `x` on another article has not, so marking that one
 * closes them. That skips the refresh, which would drop the other article too:
 * the lists refresh once its suggestions close.
 */
export const useNotInterested = (article: CardArticle): NotInterested => {
  const router = useRouter();
  const [opening, setOpening] = useState<Opening | null>(null);
  // What Undo gives back: the status the server reported the article held or the
  // one the page has shown since, whichever came last. FILTERED on the page is
  // the marking itself and changes nothing here.
  const [shownStatus, setShownStatus] = useState(article.status);
  const [previousStatus, setPreviousStatus] = useState(article.status);
  if (article.status !== shownStatus) {
    setShownStatus(article.status);
    if (article.status !== "FILTERED") setPreviousStatus(article.status);
  }
  const [suggestions, setSuggestions] = useState<KeywordSuggestions>({
    status: "generating",
  });
  const [added, setAdded] = useState<string[]>([]);
  const offered = opening !== null || article.status !== "FILTERED";

  const close = (closing: Opening | null) => {
    if (hide(closing)) router.refresh();
  };

  const mark = async () => {
    hide(current);
    const opened = { hide: () => setOpening(null) };
    current = opened;
    setOpening(opened);
    setSuggestions({ status: "generating" });
    setAdded([]);

    try {
      const reported = await markArticleAsNotInteresting(article.id);
      // The page may not show yet that the article was marked before. The server
      // then reports it filtered, and what it held before that marking stands.
      if (reported !== "FILTERED") setPreviousStatus(reported);
    } catch {
      toast.error("An error occurred marking the article as not interested.");
      // By now the reader may have closed these suggestions or opened others.
      close(opened);
      return;
    }

    try {
      const generated = await suggestFilterKeywords(article.id);
      setSuggestions({ status: "ready", suggestions: generated });
    } catch {
      // Not an error the reader has to act on: they can still type a keyword
      // of their own, and the article is already filtered.
      setSuggestions({ status: "unavailable" });
    }
  };

  return {
    offered,
    open: opening !== null,
    suggestions,
    added,
    choose: async () => {
      if (opening) close(opening);
      else if (offered) await mark();
    },
    close: () => close(opening),
    undo: async () => {
      const undone = await undo(() =>
        undoArticleStatusChange(article.id, previousStatus),
      );
      if (undone) hide(opening);
    },
    changeKeywords: async (next) => {
      const inserted = next.find((entry) => !added.includes(entry));
      const removed = added.find((entry) => !next.includes(entry));

      setAdded(next);

      if (inserted) {
        await addFeedFilter(article.feed.id, "DISINTEREST", inserted);
      }

      if (removed) {
        await removeFeedFilter(article.feed.id, "DISINTEREST", removed);
      }
    },
  };
};
