"use client";

import AllCaughtUp from "@/app/feed/all-caught-up";
import {
  type Aim,
  aimOf,
  type Drag,
  horizontalVelocityOf,
  type Sample,
  type SwipeDirection,
  tiltOf,
} from "@/app/feed/triage-mode/swipe";
import ArticleCard from "@/components/article/article-card";
import { dismiss } from "@/components/article/dismiss-button";
import { saveForLater } from "@/components/article/toggle-read-later-button";
import PrototypeSwitcher from "@/components/prototype-switcher";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { BookmarkIcon, CheckIcon, ThumbsDownIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** Which way the top card leaves: Not Interested drops it. */
type Exit = SwipeDirection | "down";

// PROTOTYPE (#935): the stamp also aims down, at Not Interested.
type Stamp = { direction: SwipeDirection | "down" | null; armed: boolean };

const AT_REST: Stamp = { direction: null, armed: false };

/** A drag in progress: where it started and the latest pointer positions. */
interface Gesture extends Drag {
  start: Sample;
  samples: Sample[];
  // PROTOTYPE (#935): vertical speed and card height, for the swipe down.
  vy: number;
  height: number;
}

/**
 * PROTOTYPE (#935): the swipe down, with the prototype's vertical values:
 * past max(20% of the card's height, 120 px), or a flick faster than
 * 0.6 px/ms that went at least 30 px.
 */
const aimWithDown = (
  drag: Gesture,
): Omit<Aim, "direction"> & { direction: Stamp["direction"] } => {
  if (Math.abs(drag.dy) <= Math.abs(drag.dx) || drag.dy <= 0) {
    return aimOf(drag);
  }
  const limit = Math.max(120, drag.height * 0.2);
  return {
    direction: drag.dy > 10 ? "down" : null,
    progress: Math.min(1, drag.dy / limit),
    armed: drag.dy >= limit || (drag.vy > 0.6 && drag.dy > 30),
  };
};

const PROTOTYPE_VARIANTS = [
  { key: "popover", name: "Card's own popover" },
  { key: "sheet", name: "Bottom sheet" },
  { key: "dialog", name: "Dialog" },
];

/** What each swipe does, and what its stamp on the card says. */
const SWIPES = {
  left: {
    label: "Dismiss",
    Icon: CheckIcon,
    action: dismiss,
    failureVerb: "dismissing",
  },
  right: {
    label: "Read Later",
    Icon: BookmarkIcon,
    action: saveForLater,
    failureVerb: "saving for later",
  },
} as const;

const EXIT_MS = 220;
const SPRING_BACK_MS = 200;

/** A leaving card flies this many screen widths or heights away. */
const EXIT_DISTANCE = 1.2;
const EXIT_TILT = 25;

/** The card behind the top one waits this much lower and smaller. */
const UPCOMING_OFFSET = 10;
const UPCOMING_SCALE = 0.96;

/** The stamp's opacity once it aims at an action, before any progress. */
const STAMP_MIN_OPACITY = 0.3;

/**
 * The pointer positions a drag keeps, enough to cover the velocity window
 * at any pointer event rate a phone reports.
 */
const KEPT_SAMPLES = 10;

/** Presses on these work as on the list's card, and never start a drag. */
const INTERACTIVE = "button, a, input, textarea, select, [role='button']";

/**
 * The card behind the top one, moving into place as the drag progresses
 * from 0 to 1.
 */
const upcomingTransform = (progress = 0) =>
  `translate3d(0, ${(1 - progress) * UPCOMING_OFFSET}px, 0) scale(${UPCOMING_SCALE + progress * (1 - UPCOMING_SCALE)})`;

const exitTransform = (exit: Exit, dx: number, dy: number) => {
  switch (exit) {
    case "left":
      return `translate3d(${-window.innerWidth * EXIT_DISTANCE}px, ${dy}px, 0) rotate(${-EXIT_TILT}deg)`;
    case "right":
      return `translate3d(${window.innerWidth * EXIT_DISTANCE}px, ${dy}px, 0) rotate(${EXIT_TILT}deg)`;
    case "down":
      return `translate3d(${dx}px, ${window.innerHeight * EXIT_DISTANCE}px, 0)`;
  }
};

const StampContent = ({
  direction,
}: {
  direction: SwipeDirection | "down";
}) => {
  const { label, Icon } =
    direction === "down"
      ? { label: "Not Interested", Icon: ThumbsDownIcon }
      : SWIPES[direction];
  return (
    <>
      <Icon className="size-5" />
      {label}
    </>
  );
};

/**
 * Triage Mode: the unread articles one card at a time, newest first. Swipe
 * left to dismiss, right to save for later; the card's own buttons move on
 * to the next card the same way.
 *
 * The drag writes the card's transform straight to the element once per
 * animation frame and re-renders only when the stamp changes, so the card
 * keeps up with the finger on a phone.
 */
const TriageCards = ({ articles }: { articles: ListedArticle[] }) => {
  // Articles whose card has left. An id stays here until the server stops
  // listing it, so an Undo that puts the article back shows it again.
  const [gone, setGone] = useState<ReadonlySet<number>>(() => new Set());
  // The top card is held even once the server stops listing it: a card
  // button changes the article first and moves on after, and Not Interested
  // keeps its popover open on the card in between.
  const [top, setTop] = useState<ListedArticle | undefined>(articles[0]);
  const [stamp, setStamp] = useState<Stamp>(AT_REST);

  const topCard = useRef<HTMLDivElement>(null);
  const upcomingCard = useRef<HTMLDivElement>(null);
  const stampElement = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const shownStamp = useRef(stamp);
  const leaving = useRef(false);

  const listed = new Set(articles.map((article) => article.id));
  if ([...gone].some((id) => !listed.has(id))) {
    setGone(new Set([...gone].filter((id) => listed.has(id))));
  }

  const remaining = articles.filter((article) => !gone.has(article.id));
  const current =
    top && !gone.has(top.id)
      ? (remaining.find((article) => article.id === top.id) ?? top)
      : remaining[0];
  if (current !== top) {
    setTop(current);
  }
  const upcoming = remaining.find((article) => article.id !== current?.id);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const showStamp = (value: Stamp) => {
    if (
      value.direction !== shownStamp.current.direction ||
      value.armed !== shownStamp.current.armed
    ) {
      shownStamp.current = value;
      setStamp(value);
    }
  };

  const paint = () => {
    frame.current = null;
    const drag = gesture.current;
    if (!drag || !topCard.current) return;

    const aim = aimWithDown(drag);
    topCard.current.style.transform = `translate3d(${drag.dx}px, ${drag.dy}px, 0) rotate(${tiltOf(drag)}deg)`;
    if (upcomingCard.current) {
      upcomingCard.current.style.transform = upcomingTransform(aim.progress);
    }
    if (stampElement.current) {
      stampElement.current.style.opacity = aim.direction
        ? String(STAMP_MIN_OPACITY + aim.progress * (1 - STAMP_MIN_OPACITY))
        : "0";
    }
    showStamp({ direction: aim.direction, armed: aim.armed });
  };

  const cancelFrame = () => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  };

  /** Eases both cards back to where they rest. */
  const springBack = () => {
    gesture.current = null;
    const transition = `transform ${SPRING_BACK_MS}ms ease-out`;
    if (topCard.current) {
      topCard.current.style.transition = transition;
      topCard.current.style.transform = "";
    }
    if (upcomingCard.current) {
      upcomingCard.current.style.transition = transition;
      upcomingCard.current.style.transform = upcomingTransform();
    }
    if (stampElement.current) stampElement.current.style.opacity = "0";
    showStamp(AT_REST);
  };

  /**
   * Flies the top card off and brings the next one forward. `action`, when
   * given, triages the article meanwhile; if it fails, the card comes back
   * on top.
   */
  const leave = async (
    exit: Exit,
    action?: { run: () => Promise<void>; failureVerb: string },
  ) => {
    const article = current;
    if (!article || leaving.current) return;
    leaving.current = true;
    cancelFrame();

    const drag = gesture.current;
    gesture.current = null;
    if (topCard.current) {
      topCard.current.style.transition = `transform ${EXIT_MS}ms ease-in`;
      topCard.current.style.transform = exitTransform(
        exit,
        drag?.dx ?? 0,
        drag?.dy ?? 0,
      );
    }
    if (upcomingCard.current) {
      upcomingCard.current.style.transition = `transform ${EXIT_MS}ms ease-out`;
      upcomingCard.current.style.transform = upcomingTransform(1);
    }

    const succeeded = action
      ? action.run().then(
          () => true,
          () => false,
        )
      : Promise.resolve(true);
    await new Promise((resolve) => setTimeout(resolve, EXIT_MS));

    leaving.current = false;
    showStamp(AT_REST);
    setGone((previous) => new Set(previous).add(article.id));

    if (!(await succeeded)) {
      // React may not have rendered the card's departure yet, in which case
      // the same element stays on top: bring it back from off-screen.
      springBack();
      setGone((previous) => {
        const without = new Set(previous);
        without.delete(article.id);
        return without;
      });
      setTop(article);
      toast.error(`An error occurred ${action?.failureVerb} the article.`);
    }
  };

  const swipe = (direction: SwipeDirection) => {
    const article = current;
    if (!article) return;
    const { action, failureVerb } = SWIPES[direction];
    leave(direction, { run: () => action(article), failureVerb });
  };

  const prototypeVariant = useSearchParams().get("variant") ?? "popover";

  /** Presses the top card's own Not Interested button (the visible one). */
  const pressNotInterested = () => {
    const buttons = topCard.current?.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Not interested"]',
    );
    [...(buttons ?? [])].find((button) => button.offsetParent)?.click();
  };

  /**
   * PROTOTYPE (#935): the swipe down marks the article Not Interested and
   * opens the keyword suggestions. "popover": the card springs back and its
   * own popover opens on it. "sheet" / "dialog": the card drops away, the
   * next one comes forward, and the content opens over it. Either way the
   * card leaves for good when the suggestions close, as with the button.
   */
  const swipeDown = () => {
    if (prototypeVariant === "popover") {
      springBack();
      pressNotInterested();
      return;
    }
    cancelFrame();
    const drag = gesture.current;
    gesture.current = null;
    if (topCard.current) {
      topCard.current.style.transition = `transform ${EXIT_MS}ms ease-in`;
      topCard.current.style.transform = exitTransform(
        "down",
        drag?.dx ?? 0,
        drag?.dy ?? 0,
      );
    }
    if (upcomingCard.current) {
      upcomingCard.current.style.transition = `transform ${EXIT_MS}ms ease-out`;
      upcomingCard.current.style.transform = upcomingTransform(1);
    }
    showStamp(AT_REST);
    pressNotInterested();
  };

  useEffect(() => {
    // PROTOTYPE (#935): Undo in the suggestions brings the card back.
    const onUndo = () => springBack();
    window.addEventListener("prototype:not-interested-undo", onUndo);
    return () =>
      window.removeEventListener("prototype:not-interested-undo", onUndo);
  });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      leaving.current ||
      !topCard.current ||
      // React bubbles events from portals, such as the Not Interested
      // popover, through the card although they are not on it.
      !event.currentTarget.contains(target) ||
      target.closest(INTERACTIVE)
    ) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const start = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    gesture.current = {
      start,
      samples: [start],
      width: topCard.current.getBoundingClientRect().width,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
      height: topCard.current.getBoundingClientRect().height,
    };
    topCard.current.style.transition = "none";
    if (upcomingCard.current) upcomingCard.current.style.transition = "none";
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = gesture.current;
    if (!drag) return;

    const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    drag.samples = [...drag.samples.slice(-KEPT_SAMPLES), sample];
    drag.dx = sample.x - drag.start.x;
    drag.dy = sample.y - drag.start.y;
    drag.vx = horizontalVelocityOf(drag.samples);
    const last = drag.samples[drag.samples.length - 1];
    const first =
      drag.samples.find((s) => last.t - s.t <= 80) ?? drag.samples[0];
    drag.vy = (last.y - first.y) / Math.max(1, last.t - first.t);
    if (frame.current === null) frame.current = requestAnimationFrame(paint);
  };

  const onPointerUp = () => {
    const drag = gesture.current;
    if (!drag) return;
    cancelFrame();

    const aim = aimWithDown(drag);
    const direction = aim.direction;
    if (!aim.armed || !direction) {
      springBack();
    } else if (direction === "down") {
      swipeDown();
    } else {
      swipe(direction);
    }
  };

  const onPointerCancel = () => {
    if (!gesture.current) return;
    cancelFrame();
    springBack();
  };

  const switcher = (
    <PrototypeSwitcher
      variants={PROTOTYPE_VARIANTS}
      current={prototypeVariant}
    />
  );

  if (!current) {
    return (
      <>
        <AllCaughtUp />
        {switcher}
      </>
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-4xl">
      {upcoming && (
        <div
          key={upcoming.id}
          ref={upcomingCard}
          inert
          className="absolute inset-0 overflow-hidden rounded-xl will-change-transform"
          style={{ transform: upcomingTransform() }}
        >
          <ArticleCard article={upcoming} className="h-full" />
        </div>
      )}

      <div
        key={current.id}
        ref={topCard}
        data-testid="triage-card"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        className="relative touch-none will-change-transform select-none"
      >
        <ArticleCard
          article={current}
          onAfterDismiss={() => leave("left")}
          onAfterReadLater={() => leave("right")}
          onAfterNotInterested={() => leave("down")}
        />

        <div
          ref={stampElement}
          aria-hidden
          className={cn(
            "bg-card pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border-2 px-3 py-1 text-lg font-bold tracking-wide uppercase",
            stamp.armed
              ? "border-primary text-primary"
              : "border-muted-foreground text-muted-foreground",
          )}
          style={{ opacity: 0 }}
        >
          {stamp.direction && <StampContent direction={stamp.direction} />}
        </div>
      </div>
      {switcher}
    </div>
  );
};

export default TriageCards;
