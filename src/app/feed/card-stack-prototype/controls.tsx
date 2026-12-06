"use client";

// PROTOTYPE (#928): three placements of the article list's own action
// buttons for the Card Stack. Same Button variants, icons and labels as the
// list card's footer (Dismiss ✓, Summarize ✨, Read ↗ as labeled secondary
// buttons; Read Later and Not Interested as icon buttons), with key hints
// on desktop.

import {
  type Direction,
  KeyHint,
} from "@/app/feed/card-stack-prototype/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  BookmarkIcon,
  CheckIcon,
  ClockIcon,
  ExternalLink,
  Sparkles,
  ThumbsDownIcon,
} from "lucide-react";

export type ControlsKind = "footer" | "below" | "split";

export interface Act {
  triage: (direction: Direction) => void;
  summary: () => void;
}

/** Keeps a press on a button from starting a drag of the card under it. */
const noDrag = {
  onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
};

const IconButtons = ({
  act,
  variant,
}: {
  act: Act;
  variant: "secondary" | "ghost";
}) => (
  <>
    <Button
      {...noDrag}
      variant={variant}
      size="icon"
      aria-label="Read Later"
      title="Read Later (l)"
      onClick={() => act.triage("right")}
      className="cursor-pointer"
    >
      <BookmarkIcon className="size-4" />
    </Button>
    <Button
      {...noDrag}
      variant={variant}
      size="icon"
      aria-label="Not interested"
      title="Not interested (x)"
      onClick={() => act.triage("down")}
      className="cursor-pointer"
    >
      <ThumbsDownIcon className="size-4" />
    </Button>
  </>
);

const LabeledButtons = ({
  act,
  className,
}: {
  act: Act;
  className: string;
}) => (
  <>
    <Button
      {...noDrag}
      variant="secondary"
      onClick={() => act.triage("left")}
      className={className}
    >
      <CheckIcon className="size-4" />
      Dismiss
      <KeyHint>m</KeyHint>
    </Button>
    <Button
      {...noDrag}
      variant="secondary"
      onClick={act.summary}
      className={className}
    >
      <Sparkles className="mr-1 size-4" />
      Summarize
      <KeyHint>s</KeyHint>
    </Button>
    <Button
      {...noDrag}
      variant="secondary"
      onClick={() => act.triage("up")}
      className={className}
    >
      <ExternalLink className="mr-1 size-4" />
      Read
      <KeyHint>v</KeyHint>
    </Button>
  </>
);

const ReadingTime = ({ text }: { text: string | null }) =>
  text ? (
    <span className="text-muted-foreground flex items-center gap-1 text-xs">
      <ClockIcon className="size-3" />
      {text}
    </span>
  ) : null;

/**
 * The list card's footer, unchanged in layout. Desktop: one row. Mobile:
 * reading time with ghost icon buttons, then full-width labeled buttons.
 * Used inside the card ("footer") and right under it ("below").
 */
export const ListFooterActions = ({
  act,
  readingTime,
}: {
  act: Act;
  readingTime: string | null;
}) => (
  <>
    <div className="flex w-full items-center gap-2 md:hidden">
      <ReadingTime text={readingTime} />
      <div className="grow" />
      <IconButtons act={act} variant="ghost" />
    </div>
    <div className="flex w-full gap-2 md:hidden">
      <LabeledButtons
        act={act}
        className="min-w-0 flex-1 shrink cursor-pointer justify-center px-2 text-sm"
      />
    </div>
    <div className="hidden md:flex md:w-full md:items-center md:gap-2">
      <ReadingTime text={readingTime} />
      <div className="grow" />
      <IconButtons act={act} variant="secondary" />
      <LabeledButtons
        act={act}
        className="cursor-pointer justify-start text-sm"
      />
    </div>
  </>
);

/**
 * Split: the same buttons, arranged like the swipes. Dismiss sits under the
 * card's left edge and Read Later (labeled here) under its right edge; Read
 * and Not Interested stay in between. Mobile: Dismiss and Read Later share
 * the full-width row, the rest are ghost icons above it.
 */
const SplitActions = ({ act }: { act: Act }) => (
  <div className="flex w-full max-w-4xl flex-col gap-2">
    <div className="flex w-full items-center justify-end gap-2 md:hidden">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Summarize"
        onClick={act.summary}
      >
        <Sparkles className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Read"
        onClick={() => act.triage("up")}
      >
        <ExternalLink className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Not interested"
        onClick={() => act.triage("down")}
      >
        <ThumbsDownIcon className="size-4" />
      </Button>
    </div>
    <div className="flex w-full items-center gap-2">
      <Button
        variant="secondary"
        onClick={() => act.triage("left")}
        className="flex-1 cursor-pointer justify-center text-sm md:flex-none"
      >
        <CheckIcon className="size-4" />
        Dismiss
        <KeyHint>m</KeyHint>
      </Button>
      <div className="hidden grow items-center justify-center gap-2 md:flex">
        <Button
          variant="ghost"
          onClick={act.summary}
          className="cursor-pointer text-sm"
        >
          <Sparkles className="mr-1 size-4" />
          Summarize
          <KeyHint>s</KeyHint>
        </Button>
        <Button
          variant="ghost"
          onClick={() => act.triage("up")}
          className="cursor-pointer text-sm"
        >
          <ExternalLink className="mr-1 size-4" />
          Read
          <KeyHint>v</KeyHint>
        </Button>
        <Button
          variant="ghost"
          onClick={() => act.triage("down")}
          className="cursor-pointer text-sm"
        >
          <ThumbsDownIcon className="size-4" />
          Not interested
          <KeyHint>x</KeyHint>
        </Button>
      </div>
      <Button
        variant="secondary"
        onClick={() => act.triage("right")}
        className="flex-1 cursor-pointer justify-center text-sm md:flex-none"
      >
        <BookmarkIcon className="size-4" />
        Read Later
        <KeyHint>l</KeyHint>
      </Button>
    </div>
  </div>
);

/** Buttons that go under the card; "footer" lives inside the card instead. */
export const Controls = ({
  kind,
  act,
  readingTime,
}: {
  kind: ControlsKind;
  act: Act;
  readingTime: string | null;
}) => {
  if (kind === "split") return <SplitActions act={act} />;
  if (kind === "below") {
    return (
      <div className={cn("flex w-full max-w-4xl flex-col gap-3 px-4 md:px-6")}>
        <ListFooterActions act={act} readingTime={readingTime} />
      </div>
    );
  }
  return null;
};
