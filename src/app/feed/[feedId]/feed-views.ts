import type { ArticleView } from "@/lib/repository/articleRepository";

/** A feed's View menu options, in menu order, by their `?show=` value. */
export const feedViewOptions = [
  { show: "unread", label: "Inbox", view: "inbox" },
  { show: "read-later", label: "Read Later", view: "readLater" },
  { show: "dismissed", label: "Dismissed", view: "history" },
  { show: "filtered", label: "Filtered", view: "filtered" },
  { show: "all", label: "All articles", view: "all" },
] as const satisfies { show: string; label: string; view: ArticleView }[];

/** The article view a `?show=` value selects; anything else is the inbox. */
export const feedViewFor = (show: string | undefined): ArticleView =>
  feedViewOptions.find((option) => option.show === show)?.view ?? "inbox";
