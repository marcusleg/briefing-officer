"use client";

// PROTOTYPE (#928): four designs for the Card Stack's buttons, each right
// under the card, each with a desktop (md and up) and a mobile form.

import {
  ACTIONS,
  type Direction,
  KeyHint,
} from "@/app/feed/card-stack-prototype/shared";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { cn } from "@/lib/utils";

export type ControlsKind = "round" | "toolbar" | "directional" | "strip";

type Act = (direction: Direction) => void;

const ARROWS: Record<Direction, string> = {
  left: "←",
  right: "→",
  up: "↑",
  down: "↓",
};

/**
 * Round: Tinder-style circles. The two everyday actions (Dismiss, Read
 * Later) are bigger than the occasional ones at the ends. Desktop adds a
 * label and key under each circle.
 */
const RoundControls = ({ act }: { act: Act }) => (
  <div className="flex items-start justify-center gap-4 md:gap-8">
    {(["down", "left", "right", "up"] as Direction[]).map((direction) => {
      const { Icon, label, key } = ACTIONS[direction];
      const main = direction === "left" || direction === "right";
      return (
        <div key={direction} className="flex flex-col items-center gap-1.5">
          <button
            aria-label={label}
            onClick={() => act(direction)}
            className={cn(
              "bg-card hover:border-primary hover:text-primary flex items-center justify-center rounded-full border transition-colors",
              main ? "size-16 md:size-14" : "size-12 md:size-11",
            )}
          >
            <Icon className={main ? "size-6" : "size-5"} />
          </button>
          <span className="text-muted-foreground hidden items-center gap-1 text-xs md:flex">
            {label} <KeyHint>{key}</KeyHint>
          </span>
        </div>
      );
    })}
  </div>
);

/**
 * Toolbar: one row of equal buttons as wide as the card. Desktop: icon,
 * label and key in a line. Mobile: icon over a short label.
 */
const ToolbarControls = ({ act }: { act: Act }) => (
  <ButtonGroup className="w-full max-w-4xl">
    {(["left", "right", "up", "down"] as Direction[]).map((direction) => {
      const { Icon, label, key } = ACTIONS[direction];
      return (
        <Button
          key={direction}
          variant="outline"
          onClick={() => act(direction)}
          className="bg-card h-14 min-w-0 flex-1 flex-col gap-1 px-1 text-xs leading-tight whitespace-normal md:h-10 md:flex-row md:gap-2 md:px-3 md:text-sm"
        >
          <Icon className="size-5 md:size-4" />
          {label}
          <KeyHint>{key}</KeyHint>
        </Button>
      );
    })}
  </ButtonGroup>
);

/**
 * Strip: swipe first. Desktop: a quiet row of text buttons with keys.
 * Mobile: no buttons, only a reminder of where each swipe goes.
 */
const StripControls = ({ act }: { act: Act }) => (
  <>
    <div className="hidden items-center justify-center gap-1 md:flex">
      {(["left", "right", "up", "down"] as Direction[]).map((direction) => {
        const { Icon, label, key } = ACTIONS[direction];
        return (
          <Button
            key={direction}
            variant="ghost"
            size="sm"
            onClick={() => act(direction)}
            className="text-muted-foreground"
          >
            <Icon />
            {label}
            <KeyHint>{key}</KeyHint>
          </Button>
        );
      })}
    </div>
    <p className="text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm md:hidden">
      {(["left", "right", "up", "down"] as Direction[]).map((direction) => (
        <span key={direction}>
          {ARROWS[direction]} {ACTIONS[direction].label}
        </span>
      ))}
    </p>
  </>
);

/** Mobile half of Directional: a small cross that mirrors the swipes. */
const DPad = ({ act }: { act: Act }) => {
  const cell: Record<Direction, string> = {
    up: "col-start-2 row-start-1",
    left: "col-start-1 row-start-2",
    right: "col-start-3 row-start-2",
    down: "col-start-2 row-start-3",
  };
  return (
    <div className="mx-auto grid w-fit grid-cols-3 grid-rows-3 gap-1 md:hidden">
      {(Object.keys(cell) as Direction[]).map((direction) => {
        const { Icon, label } = ACTIONS[direction];
        return (
          <button
            key={direction}
            aria-label={label}
            onClick={() => act(direction)}
            className={cn(
              "bg-card hover:border-primary hover:text-primary flex size-12 items-center justify-center rounded-md border transition-colors",
              cell[direction],
            )}
          >
            <Icon className="size-5" />
          </button>
        );
      })}
    </div>
  );
};

const SideButton = ({
  direction,
  act,
  className,
}: {
  direction: Direction;
  act: Act;
  className?: string;
}) => {
  const { Icon, label, key } = ACTIONS[direction];
  const vertical = direction === "left" || direction === "right";
  return (
    <button
      onClick={() => act(direction)}
      className={cn(
        "text-muted-foreground hover:border-primary hover:text-primary hidden items-center justify-center gap-2 rounded-md border text-sm transition-colors md:flex",
        vertical ? "w-24 flex-col self-stretch" : "h-9 px-4",
        className,
      )}
    >
      <Icon className="size-4" />
      {label}
      <KeyHint>{key}</KeyHint>
    </button>
  );
};

/**
 * Directional: each button sits where its swipe goes. Desktop: Dismiss on
 * the left of the card, Read Later on the right, Open above, Not
 * Interested below. Mobile: the card, then a d-pad.
 */
export const DirectionalLayout = ({
  card,
  act,
}: {
  card: React.ReactNode;
  act: Act;
}) => (
  <div className="flex w-full max-w-[64rem] flex-col gap-3">
    <SideButton direction="up" act={act} className="self-center" />
    <div className="flex items-stretch gap-3">
      <SideButton direction="left" act={act} />
      <div className="min-w-0 flex-1">{card}</div>
      <SideButton direction="right" act={act} />
    </div>
    <SideButton direction="down" act={act} className="self-center" />
    <DPad act={act} />
  </div>
);

export const Controls = ({ kind, act }: { kind: ControlsKind; act: Act }) => {
  if (kind === "round") return <RoundControls act={act} />;
  if (kind === "toolbar") return <ToolbarControls act={act} />;
  return <StripControls act={act} />;
};
