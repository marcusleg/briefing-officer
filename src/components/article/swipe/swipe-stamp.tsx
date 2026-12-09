"use client";

import { cn } from "@/lib/utils";
import {
  BookmarkIcon,
  BookOpenIcon,
  CheckIcon,
  ThumbsDownIcon,
  Undo2Icon,
} from "lucide-react";
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** What the stamp says for each action a swipe can aim at. */
const STAMPS = {
  dismiss: { label: "Dismiss", Icon: CheckIcon },
  restore: { label: "Restore", Icon: Undo2Icon },
  readLater: { label: "Read Later", Icon: BookmarkIcon },
  notInterested: { label: "Not Interested", Icon: ThumbsDownIcon },
  readNow: { label: "Read Now", Icon: BookOpenIcon },
} as const;

export type StampAction = keyof typeof STAMPS;

/** What a release now would do, as far as the drag has got. */
export interface StampAim {
  /** The action aimed at, if any. */
  action: StampAction | null;
  /** 0 at rest, 1 once a release would commit on distance alone. */
  progress: number;
  /** Whether a release now would commit the swipe. */
  armed: boolean;
}

export interface StampHandle {
  show: (aim: StampAim) => void;
  hide: () => void;
}

type Stamp = Pick<StampAim, "action" | "armed">;

const AT_REST: Stamp = { action: null, armed: false };

/** The stamp's opacity once it aims at an action, before any progress. */
const MIN_OPACITY = 0.3;

const StampContent = ({ action }: { action: StampAction }) => {
  const { label, Icon } = STAMPS[action];
  return (
    <>
      <Icon className="size-10" />
      {label}
    </>
  );
};

/**
 * The stamp naming the action a swipe aims at, centered on the screen rather
 * than on the card, so it stays legible however far the card moves. It keeps
 * its own state, so a change of aim re-renders only the stamp, never the
 * cards; its own compositing layer lets the opacity change every frame
 * without repainting the page beneath it.
 */
const SwipeStamp = ({ ref }: { ref: Ref<StampHandle> }) => {
  const [stamp, setStamp] = useState<Stamp>(AT_REST);
  const element = useRef<HTMLDivElement>(null);
  const shown = useRef(stamp);

  useImperativeHandle(ref, () => {
    // Keeps what it says, out of sight: clearing it would lay out and paint
    // the stamp again, holding up the card just as it takes off.
    const hide = () => {
      if (element.current) element.current.style.opacity = "0";
    };
    const show = ({ action, progress, armed }: StampAim) => {
      if (!action) {
        hide();
        return;
      }
      if (element.current) {
        element.current.style.opacity = String(
          MIN_OPACITY + progress * (1 - MIN_OPACITY),
        );
      }
      if (action !== shown.current.action || armed !== shown.current.armed) {
        shown.current = { action, armed };
        // Rendered at once, so the opacity never shows the last label.
        flushSync(() => setStamp(shown.current));
      }
    };
    return { show, hide };
  }, []);

  return (
    <div
      ref={element}
      data-testid="swipe-stamp"
      aria-hidden
      className={cn(
        "bg-card pointer-events-none fixed top-1/2 left-1/2 z-40 flex -translate-1/2 flex-col items-center gap-3 rounded-xl border-2 px-8 py-5 text-2xl font-bold tracking-wide whitespace-nowrap uppercase will-change-[opacity]",
        stamp.armed
          ? "border-primary text-primary"
          : "border-muted-foreground text-muted-foreground",
      )}
      style={{ opacity: 0 }}
    >
      {stamp.action && <StampContent action={stamp.action} />}
    </div>
  );
};

export default SwipeStamp;
