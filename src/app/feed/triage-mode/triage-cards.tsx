"use client";

import AllCaughtUp from "@/app/feed/all-caught-up";
import {
  type Aim,
  type AimDirection,
  aimOf,
  type Drag,
  horizontalVelocityOf,
  type Sample,
  type SwipeDirection,
  tiltOf,
  verticalVelocityOf,
} from "@/app/feed/triage-mode/swipe";
import ArticleCard from "@/components/article/article-card";
import { dismiss } from "@/components/article/dismiss-button";
import { offerNotInterestedUndo } from "@/components/article/not-interested-button";
import { saveForLater } from "@/components/article/toggle-read-later-button";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { BookmarkIcon, CheckIcon, ExternalLinkIcon } from "lucide-react";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** Which way the top card leaves: Not Interested drops it. */
type Exit = SwipeDirection | "down";

type Stamp = Pick<Aim, "direction" | "armed">;

const AT_REST: Stamp = { direction: null, armed: false };

/** A drag in progress: where it started and the latest pointer positions. */
interface Gesture extends Drag {
  start: Sample;
  samples: Sample[];
}

/**
 * Where a card that has left stands: hidden while the server still lists its
 * article, then unlisted once the server stops.
 */
type Departure = "listed" | "unlisted";

/** What each swipe that sends the card away does. */
const SWIPES = {
  left: { action: dismiss, failureVerb: "dismissing" },
  right: { action: saveForLater, failureVerb: "saving for later" },
} as const;

/** What the stamp on the card says while a swipe is aimed. */
const STAMPS = {
  left: { label: "Dismiss", Icon: CheckIcon },
  right: { label: "Read Later", Icon: BookmarkIcon },
  up: { label: "Open Source", Icon: ExternalLinkIcon },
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

const StampContent = ({ direction }: { direction: AimDirection }) => {
  const { label, Icon } = STAMPS[direction];
  return (
    <>
      <Icon className="size-5" />
      {label}
    </>
  );
};

/**
 * Triage Mode: the unread articles one card at a time, newest first. Swipe
 * left to dismiss, right to save for later, up to open the source in a new
 * tab and keep the card; the card's own buttons move on to the next card the
 * same way. Every triage offers an Undo, and an article the server lists
 * again after its card left, which is what an Undo does, comes back on top.
 *
 * The drag writes the card's transform straight to the element once per
 * animation frame and re-renders only when the stamp changes, so the card
 * keeps up with the finger on a phone.
 */
const TriageCards = ({ articles }: { articles: ListedArticle[] }) => {
  // Articles whose card has left, and whether the server still lists them.
  const [gone, setGone] = useState<ReadonlyMap<number, Departure>>(
    () => new Map(),
  );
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

  // A card that left comes back on top once the server lists its article
  // again after having stopped: an Undo put it back.
  const listed = new Map(articles.map((article) => [article.id, article]));
  const nextGone = new Map(gone);
  let onTop = top;
  for (const [id, departure] of gone) {
    const article = listed.get(id);
    if (departure === "listed" && !article) {
      nextGone.set(id, "unlisted");
    } else if (departure === "unlisted" && article) {
      nextGone.delete(id);
      onTop = article;
    }
  }
  const changed =
    nextGone.size !== gone.size ||
    [...nextGone].some(([id, departure]) => gone.get(id) !== departure);
  if (changed) {
    setGone(nextGone);
  }

  const remaining = articles.filter((article) => !nextGone.has(article.id));
  const current =
    onTop && !nextGone.has(onTop.id)
      ? (remaining.find((article) => article.id === onTop.id) ?? onTop)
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

    const aim = aimOf(drag);
    topCard.current.style.transform = `translate3d(${drag.dx}px, ${drag.dy}px, 0) rotate(${tiltOf(drag)}deg)`;
    // Only a swipe that sends the card away brings the next one forward.
    if (upcomingCard.current) {
      upcomingCard.current.style.transform = upcomingTransform(
        aim.direction === "up" ? 0 : aim.progress,
      );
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
    setGone((previous) => new Map(previous).set(article.id, "listed"));

    if (!(await succeeded)) {
      // React may not have rendered the card's departure yet, in which case
      // the same element stays on top: bring it back from off-screen.
      springBack();
      setGone((previous) => {
        const without = new Map(previous);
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

  const openSource = () => {
    if (current) window.open(current.link, "_blank", "noopener,noreferrer");
  };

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
    drag.vy = verticalVelocityOf(drag.samples);
    if (frame.current === null) frame.current = requestAnimationFrame(paint);
  };

  const onPointerUp = () => {
    const drag = gesture.current;
    if (!drag) return;
    cancelFrame();

    const aim = aimOf(drag);
    if (!aim.armed || !aim.direction) {
      springBack();
    } else if (aim.direction === "up") {
      openSource();
      springBack();
    } else {
      swipe(aim.direction);
    }
  };

  const onPointerCancel = () => {
    if (!gesture.current) return;
    cancelFrame();
    springBack();
  };

  if (!current) {
    return <AllCaughtUp />;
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
          onAfterNotInterested={(previousStatus) => {
            offerNotInterestedUndo(current, previousStatus);
            leave("down");
          }}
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
    </div>
  );
};

export default TriageCards;
