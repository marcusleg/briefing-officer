"use client";

import { addFeedFilter, removeFeedFilter } from "@/app/feed/actions";
import {
  markArticleAsNotInteresting,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import KeywordListField from "@/components/feed/keyword-list-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Article, type ArticleStatus } from "@/generated/prisma/client";
import { useIsMobile } from "@/hooks/use-mobile";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import { sortKeywords } from "@/lib/feedFilters";
import { cn } from "@/lib/utils";
import { ThumbsDownIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";

/**
 * Offers to take back a Not Interested, as the suggestions' Undo does: the
 * article gets its status back and the keywords added stay.
 */
export const offerNotInterestedUndo = (
  article: Article,
  previousStatus: ArticleStatus,
) =>
  toast("Marked as not interested", {
    description: <span className="italic">{article.title}</span>,
    action: {
      label: "Undo",
      onClick: () => undoArticleStatusChange(article.id, previousStatus),
    },
  });

type SuggestionState =
  | { status: "generating" }
  | { status: "ready"; suggestions: string[] }
  | { status: "unavailable" };

/** An article marked Not Interested, and what its suggestions have taught. */
export interface NotInterested {
  /** The status the article held before, for Undo. */
  previousStatus: ArticleStatus | undefined;
  suggestions: SuggestionState;
  /** The keywords added to the feed's filter so far. */
  added: string[];
  /**
   * Marks the article Not Interested, then asks the AI for keywords to
   * filter. Rejects when marking fails.
   */
  mark: (article: Article) => Promise<void>;
  /** Gives the article back the status it held; the keywords added stay. */
  undo: () => Promise<void>;
  changeKeywords: (next: string[]) => Promise<void>;
}

/**
 * Not Interested and its keyword suggestions, shared by the card's button and
 * Triage Mode's swipe down.
 *
 * Marking does not revalidate the article lists: see the comment on
 * markArticleAsNotInteresting in article-actions.ts. Whoever shows the
 * suggestions refreshes once they close, so the dismissed article's card
 * survives long enough for the reader to teach the filter. Undo revalidates
 * on its own.
 */
export const useNotInterested = (): NotInterested => {
  const [article, setArticle] = useState<Article>();
  const [previousStatus, setPreviousStatus] = useState<ArticleStatus>();
  const [suggestions, setSuggestions] = useState<SuggestionState>({
    status: "generating",
  });
  const [added, setAdded] = useState<string[]>([]);
  // Counts the calls to mark. A call that a newer one has overtaken, such as
  // a swipe down on the next card in Triage Mode, leaves the state alone, so
  // its late answers never reach another article's suggestions or Undo.
  const latestMark = useRef(0);

  const mark = async (marked: Article) => {
    const call = ++latestMark.current;
    const isLatest = () => call === latestMark.current;

    setArticle(marked);
    // Holds until the server reports the status, for an Undo clicked sooner.
    setPreviousStatus(marked.status);
    setSuggestions({ status: "generating" });
    setAdded([]);

    const previous = await markArticleAsNotInteresting(marked.id);
    if (!isLatest()) return;
    setPreviousStatus(previous);

    let next: SuggestionState;
    try {
      next = {
        status: "ready",
        suggestions: await suggestFilterKeywords(marked.id),
      };
    } catch {
      // Not an error the reader has to act on — the manual input is
      // unaffected, and the article is already dismissed.
      next = { status: "unavailable" };
    }
    if (isLatest()) setSuggestions(next);
  };

  const undo = async () => {
    if (article && previousStatus) {
      await undoArticleStatusChange(article.id, previousStatus);
    }
  };

  const changeKeywords = async (next: string[]) => {
    if (!article) return;
    const inserted = next.find((entry) => !added.includes(entry));
    const removed = added.find((entry) => !next.includes(entry));

    setAdded(next);

    if (inserted) {
      await addFeedFilter(article.feedId, "DISINTEREST", inserted);
    }

    if (removed) {
      await removeFeedFilter(article.feedId, "DISINTEREST", removed);
    }
  };

  return { previousStatus, suggestions, added, mark, undo, changeKeywords };
};

/**
 * What the popover and the bottom sheet show: Undo, the AI's suggestions and
 * a field to add a keyword of one's own.
 */
const NotInterestedSuggestions = ({
  notInterested: { suggestions, added, changeKeywords },
  onUndo,
  className,
}: {
  notInterested: NotInterested;
  onUndo: () => void;
  /** For the first row, which holds Undo. */
  className?: string;
}) => {
  const unusedSuggestions =
    suggestions.status === "ready"
      ? suggestions.suggestions.filter((entry) => !added.includes(entry))
      : [];

  return (
    <>
      <div className={cn("flex items-center justify-between gap-2", className)}>
        <span className="text-sm font-medium">Marked as not interested</span>
        <Button
          variant="link"
          size="sm"
          className="h-auto cursor-pointer p-0"
          onClick={onUndo}
        >
          Undo
        </Button>
      </div>

      <p className="text-muted-foreground text-sm">
        Stop showing articles like this one:
      </p>

      {suggestions.status === "generating" && (
        <div className="flex flex-wrap gap-1">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-24" />
        </div>
      )}

      {suggestions.status === "unavailable" && (
        <p className="text-muted-foreground text-sm italic">
          No suggestions available — add one yourself below.
        </p>
      )}

      {unusedSuggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {unusedSuggestions.map((suggestion) => (
            <Badge
              key={suggestion}
              variant="outline"
              render={
                <button
                  type="button"
                  className="cursor-pointer"
                  onClick={() =>
                    changeKeywords(sortKeywords([...added, suggestion]))
                  }
                />
              }
            >
              {suggestion}
            </Badge>
          ))}
        </div>
      )}

      {/* Rendered in every state, never only as a fallback: a reader who
          wants to type their own should not have to wait for the model, and
          must still be able to filter when there is no model at all. */}
      <KeywordListField
        inputLabel="Add a keyword"
        onChange={changeKeywords}
        placeholder="press releases"
        value={added}
      />

      <p className="text-muted-foreground text-xs">
        Applies to future articles.
      </p>
    </>
  );
};

/** The keyword suggestions in a sheet from the bottom of a phone's screen. */
export const NotInterestedSheet = ({
  notInterested,
  open,
  onOpenChange,
  onUndo,
}: {
  notInterested: NotInterested;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUndo: () => void;
}) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="bottom" className="gap-3 p-4">
      <SheetTitle className="sr-only">Not interested</SheetTitle>
      {/* Keeps Undo clear of the sheet's close button. */}
      <NotInterestedSuggestions
        notInterested={notInterested}
        onUndo={onUndo}
        className="pr-8"
      />
    </SheetContent>
  </Sheet>
);

/**
 * Marks the article Not Interested at once, then offers to teach the feed's
 * filter: in a popover on larger screens, in a bottom sheet on phones.
 */
const NotInterestedButton = ({
  article,
  variant = "secondary",
  onAfterNotInterested,
}: {
  article: Article;
  variant?: "secondary" | "ghost";
  /**
   * Called when the suggestions close with the article still marked as not
   * interesting, not after Undo, with the status it held before.
   */
  onAfterNotInterested?: (previousStatus: ArticleStatus) => void;
}) => {
  const router = useRouter();
  const isMobile = useIsMobile();
  const notInterested = useNotInterested();
  const [open, setOpen] = useState(false);

  // The dismissal commits on opening, before the suggestions have taught
  // anything. Escaping them therefore leaves the article dismissed and the
  // filter untouched, which is the intended split: the suggestions are about
  // the filter, never about the article. Undo closes them directly, not
  // through this handler, so the refresh here never fires on top of Undo's
  // own revalidation.
  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);

    if (!nextOpen) {
      router.refresh();
      onAfterNotInterested?.(notInterested.previousStatus ?? article.status);
      return;
    }

    notInterested.mark(article);
  };

  const undo = async () => {
    await notInterested.undo();
    setOpen(false);
  };

  const triggerProps = {
    variant,
    size: "icon",
    className: "cursor-pointer",
    "aria-label": "Not interested",
  } as const;

  if (isMobile) {
    return (
      <>
        <Button {...triggerProps} onClick={() => handleOpenChange(true)}>
          <ThumbsDownIcon className="size-4" />
        </Button>
        <NotInterestedSheet
          notInterested={notInterested}
          open={open}
          onOpenChange={handleOpenChange}
          onUndo={undo}
        />
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger render={<Button {...triggerProps} />}>
        <ThumbsDownIcon className="size-4" />
      </PopoverTrigger>

      <PopoverContent className="flex w-80 flex-col gap-3">
        <NotInterestedSuggestions notInterested={notInterested} onUndo={undo} />
      </PopoverContent>
    </Popover>
  );
};

export default NotInterestedButton;
