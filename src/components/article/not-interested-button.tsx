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
import { useIsMobile } from "@/hooks/use-mobile";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import { sortKeywords } from "@/lib/feedFilters";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { ThumbsDownIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type SuggestionState =
  | { status: "generating" }
  | { status: "ready"; suggestions: string[] }
  | { status: "unavailable" };

/** An article marked Not Interested, and what its suggestions have taught. */
interface NotInterested {
  suggestions: SuggestionState;
  /** The keywords added to the feed's filter so far. */
  added: string[];
  /**
   * Marks the article Not Interested, then asks the AI for keywords to
   * filter.
   */
  mark: () => Promise<void>;
  /** Gives the article back the status it held; the keywords added stay. */
  undo: () => Promise<void>;
  changeKeywords: (next: string[]) => Promise<void>;
}

/**
 * Not Interested and its keyword suggestions, whether a popover or a bottom
 * sheet shows them.
 *
 * Marking does not revalidate the article lists: see the comment on
 * markArticleAsNotInteresting in article-actions.ts. Whoever shows the
 * suggestions refreshes once they close, so the filtered article's card
 * survives long enough for the reader to teach the filter. Undo revalidates
 * on its own.
 */
const useNotInterested = (article: CardArticle): NotInterested => {
  const [previousStatus, setPreviousStatus] = useState(article.status);
  const [suggestions, setSuggestions] = useState<SuggestionState>({
    status: "generating",
  });
  const [added, setAdded] = useState<string[]>([]);

  const mark = async () => {
    // Holds until the server reports the status, for an Undo clicked sooner.
    setPreviousStatus(article.status);
    setSuggestions({ status: "generating" });
    setAdded([]);

    setPreviousStatus(await markArticleAsNotInteresting(article.id));

    try {
      const generated = await suggestFilterKeywords(article.id);
      setSuggestions({ status: "ready", suggestions: generated });
    } catch {
      // Not an error the reader has to act on — the manual input is
      // unaffected, and the article is already filtered.
      setSuggestions({ status: "unavailable" });
    }
  };

  const undo = () => undoArticleStatusChange(article.id, previousStatus);

  const changeKeywords = async (next: string[]) => {
    const inserted = next.find((entry) => !added.includes(entry));
    const removed = added.find((entry) => !next.includes(entry));

    setAdded(next);

    if (inserted) {
      await addFeedFilter(article.feed.id, "DISINTEREST", inserted);
    }

    if (removed) {
      await removeFeedFilter(article.feed.id, "DISINTEREST", removed);
    }
  };

  return { suggestions, added, mark, undo, changeKeywords };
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
const NotInterestedSheet = ({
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
}: {
  article: CardArticle;
  variant?: "secondary" | "ghost";
}) => {
  const router = useRouter();
  const isMobile = useIsMobile();
  const notInterested = useNotInterested(article);
  const [open, setOpen] = useState(false);

  // Marking commits on opening, before the suggestions have taught
  // anything. Escaping them therefore leaves the article filtered and the
  // filter untouched, which is the intended split: the suggestions are about
  // the filter, never about the article. Undo closes them directly, not
  // through this handler, so the refresh here never fires on top of Undo's
  // own revalidation.
  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);

    if (!nextOpen) {
      router.refresh();
      return;
    }

    notInterested.mark();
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
