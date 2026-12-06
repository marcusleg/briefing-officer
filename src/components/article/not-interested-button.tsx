"use client";

import { addFeedFilter, removeFeedFilter } from "@/app/feed/actions";
import {
  markArticleAsNotInteresting,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import KeywordListField from "@/components/feed/keyword-list-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Article } from "@/generated/prisma/client";
import { suggestFilterKeywords } from "@/lib/ai/services/filterSuggestionService";
import { sortKeywords } from "@/lib/feedFilters";
import { ThumbsDownIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

type SuggestionState =
  | { status: "generating" }
  | { status: "ready"; suggestions: string[] }
  | { status: "unavailable" };

const NotInterestedButton = ({
  article,
  variant = "secondary",
  onAfterNotInterested,
}: {
  article: Article;
  variant?: "secondary" | "ghost";
  /**
   * Called when the popover closes with the article still marked as not
   * interesting: not after Undo.
   */
  onAfterNotInterested?: () => void;
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const variant_ = searchParams.get("variant");
  const container =
    pathname === "/feed/triage-mode" &&
    (variant_ === "sheet" || variant_ === "dialog")
      ? variant_
      : "popover";
  const [open, setOpen] = useState(false);
  const [previousStatus, setPreviousStatus] = useState(article.status);
  const [suggestions, setSuggestions] = useState<SuggestionState>({
    status: "generating",
  });
  const [added, setAdded] = useState<string[]>([]);

  // The dismissal commits here, before the popover has taught anything.
  // Escaping the popover therefore leaves the article dismissed and the filter
  // untouched, which is the intended split: the popover is about the filter,
  // never about the article.
  //
  // markArticleAsNotInteresting does not revalidate on its own — see the
  // comment on it in article-actions.ts. Revalidating the list is deferred
  // to here, when the popover actually closes, so the dismissed article's
  // ArticleCard (and this popover with it) survives long enough for the
  // reader to see the suggestions and use the manual input. The Undo button
  // takes its own path: undoArticleStatusChange revalidates itself and closes
  // the popover directly (not through this handler), so this refresh never
  // fires on top of it.
  const handleOpenChange = async (nextOpen: boolean) => {
    setOpen(nextOpen);

    if (!nextOpen) {
      router.refresh();
      onAfterNotInterested?.();
      return;
    }

    // Holds until the server reports the status, for an Undo clicked sooner.
    setPreviousStatus(article.status);
    setSuggestions({ status: "generating" });
    setAdded([]);

    setPreviousStatus(await markArticleAsNotInteresting(article.id));

    try {
      const generated = await suggestFilterKeywords(article.id);
      setSuggestions({ status: "ready", suggestions: generated });
    } catch {
      // Not an error the reader has to act on — the manual input below is
      // unaffected, and the article is already dismissed.
      setSuggestions({ status: "unavailable" });
    }
  };

  const handleKeywordsChange = async (next: string[]) => {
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

  const unusedSuggestions =
    suggestions.status === "ready"
      ? suggestions.suggestions.filter((entry) => !added.includes(entry))
      : [];

  const trigger = (
    <Button
      variant={variant}
      size="icon"
      className="cursor-pointer"
      aria-label="Not interested"
      onClick={() => handleOpenChange(true)}
    >
      <ThumbsDownIcon className="size-4" />
    </Button>
  );

  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">Marked as not interested</span>
        <Button
          variant="link"
          size="sm"
          className="h-auto cursor-pointer p-0"
          onClick={async () => {
            await undoArticleStatusChange(article.id, previousStatus);
            setOpen(false);
            // PROTOTYPE (#935): tells Triage Mode to bring the card back.
            window.dispatchEvent(new Event("prototype:not-interested-undo"));
          }}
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
                    handleKeywordsChange(sortKeywords([...added, suggestion]))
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
        onChange={handleKeywordsChange}
        placeholder="press releases"
        value={added}
      />

      <p className="text-muted-foreground text-xs">
        Applies to future articles.
      </p>
    </>
  );

  // PROTOTYPE (#935): on the Triage Mode page, `?variant=sheet|dialog`
  // shows the same content in a bottom sheet or a dialog instead.
  if (container === "sheet") {
    return (
      <>
        <Button
          variant={variant}
          size="icon"
          className="cursor-pointer"
          aria-label="Not interested"
          onClick={() => handleOpenChange(true)}
        >
          <ThumbsDownIcon className="size-4" />
        </Button>
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <SheetContent
            side="bottom"
            className="gap-3 p-4 [&>div:first-of-type]:pr-8"
          >
            <SheetTitle className="sr-only">Not interested</SheetTitle>
            {body}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  if (container === "dialog") {
    return (
      <>
        <Button
          variant={variant}
          size="icon"
          className="cursor-pointer"
          aria-label="Not interested"
          onClick={() => handleOpenChange(true)}
        >
          <ThumbsDownIcon className="size-4" />
        </Button>
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogContent className="flex flex-col gap-3 [&>div:first-of-type]:pr-8">
            <DialogTitle className="sr-only">Not interested</DialogTitle>
            {body}
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant={variant}
            size="icon"
            className="cursor-pointer"
            aria-label="Not interested"
          />
        }
      >
        <ThumbsDownIcon className="size-4" />
      </PopoverTrigger>

      <PopoverContent className="flex w-80 flex-col gap-3">
        {body}
      </PopoverContent>
    </Popover>
  );
};

export default NotInterestedButton;
