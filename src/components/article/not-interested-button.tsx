"use client";

import type { NotInterested } from "@/components/article/triage";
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
import { sortKeywords } from "@/lib/feedFilters";
import { cn } from "@/lib/utils";
import { ThumbsDownIcon } from "lucide-react";

/**
 * What the popover and the bottom sheet show: Undo, the AI's suggestions and
 * a field to add a keyword of one's own.
 */
const NotInterestedSuggestions = ({
  notInterested: { suggestions, added, undo, changeKeywords },
  className,
}: {
  notInterested: NotInterested;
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
          onClick={undo}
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

/**
 * Marks the article Not Interested at once, then offers to teach the feed's
 * filter. A card renders one button per layout and they share one
 * {@link NotInterested}, so only the button of the layout on screen shows the
 * suggestions.
 */
const NotInterestedButton = ({
  notInterested,
  suggestionsIn,
  variant = "secondary",
}: {
  notInterested: NotInterested;
  /**
   * A bottom sheet for the button of the phone layout, a popover for that of
   * larger screens.
   */
  suggestionsIn: "sheet" | "popover";
  variant?: "secondary" | "ghost";
}) => {
  const isMobile = useIsMobile();
  const { choose, close } = notInterested;
  const open = notInterested.open && isMobile === (suggestionsIn === "sheet");
  const handleOpenChange = (nextOpen: boolean) =>
    nextOpen ? choose() : close();

  const triggerProps = {
    variant,
    size: "icon",
    className: "cursor-pointer",
    "aria-label": "Not interested",
  } as const;

  if (suggestionsIn === "sheet") {
    return (
      <>
        <Button {...triggerProps} onClick={choose}>
          <ThumbsDownIcon className="size-4" />
        </Button>
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <SheetContent side="bottom" className="gap-3 p-4">
            <SheetTitle className="sr-only">Not interested</SheetTitle>
            {/* Keeps Undo clear of the sheet's close button. */}
            <NotInterestedSuggestions
              notInterested={notInterested}
              className="pr-8"
            />
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger render={<Button {...triggerProps} />}>
        <ThumbsDownIcon className="size-4" />
      </PopoverTrigger>

      <PopoverContent className="flex w-80 flex-col gap-3">
        <NotInterestedSuggestions notInterested={notInterested} />
      </PopoverContent>
    </Popover>
  );
};

export default NotInterestedButton;
