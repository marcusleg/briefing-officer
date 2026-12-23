"use client";

import {
  dismissArticle,
  markArticleAsReadLater,
  markArticleAsUnread,
  starArticle,
  undoArticleStatusChange,
  unstarArticle,
} from "@/app/feed/article-actions";
import type { ArticleStatus } from "@/generated/prisma/client";
import { isInInbox } from "@/lib/article";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { toast } from "sonner";

/**
 * Triage on the client. A button, a hotkey or a swipe says which choice the
 * reader made; this module does the rest: which action that is for the
 * article as it stands, the call to the server, the toast with its Undo, and
 * the error toast when the server refuses.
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

const undo = async (revert: () => Promise<void>) => {
  try {
    await revert();
  } catch {
    toast.error("An error occurred undoing the change.");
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
