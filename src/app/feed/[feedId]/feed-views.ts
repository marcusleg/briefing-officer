import type { ArticleView } from "@/lib/repository/articleRepository";

/** A feed's View menu options, in menu order, by their `?show=` value. */
export const feedViewOptions = [
  { show: "unread", label: "Inbox", view: "inbox" },
  { show: "read-later", label: "Read Later", view: "readLater" },
  { show: "dismissed", label: "Dismissed", view: "history" },
  { show: "filtered", label: "Filtered", view: "filtered" },
  { show: "all", label: "All articles", view: "all" },
] as const satisfies { show: string; label: string; view: ArticleView }[];

/** An article view a feed's page offers. */
export type FeedView = (typeof feedViewOptions)[number]["view"];

/** The article view a `?show=` value selects; anything else is the inbox. */
export const feedViewFor = (show: string | undefined): FeedView =>
  feedViewOptions.find((option) => option.show === show)?.view ?? "inbox";

/** The View menu's name for an article view. */
export const feedViewLabel = (view: FeedView): string =>
  feedViewOptions.find((option) => option.view === view)!.label;
