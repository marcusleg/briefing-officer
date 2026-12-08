"use client";

// PROTOTYPE: three placements of the swipe stamp, switchable via ?variant=
// on the real /feed/triage-mode route. A: centered on the screen, B: pinned
// above the stack, C: in the thumb zone with a direction arrow.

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
import {
  NotInterestedSheet,
  offerNotInterestedUndo,
  useNotInterested,
} from "@/components/article/not-interested-button";
import { saveForLater } from "@/components/article/toggle-read-later-button";
import PrototypeSwitcher, { useVariant } from "@/components/prototype-switcher";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BookmarkIcon,
  BookOpenIcon,
  CheckIcon,
  ThumbsDownIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type PointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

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

/**
 * What each sideways swipe does. The swipe down opens Not Interested's
 * suggestions instead, and moves on once they close.
 */
const SWIPES = {
  left: { action: dismiss, failureVerb: "dismissing" },
  up: { action: saveForLater, failureVerb: "saving for later" },
} as const;

/** What the stamp on the card says while a swipe is aimed. */
const STAMPS = {
  left: { label: "Dismiss", Icon: CheckIcon },
  up: { label: "Read Later", Icon: BookmarkIcon },
  down: { label: "Not Interested", Icon: ThumbsDownIcon },
  right: { label: "Read Now", Icon: BookOpenIcon },
} as const;

const ARROWS = {
  left: ArrowLeftIcon,
  right: ArrowRightIcon,
  up: ArrowUpIcon,
  down: ArrowDownIcon,
} as const;

const VARIANTS = [
  { key: "A", name: "Centered on screen" },
  { key: "B", name: "Pinned above the stack" },
  { key: "C", name: "Thumb zone with arrow" },
];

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

const exitTransform = (exit: SwipeDirection, dx: number, dy: number) => {
  switch (exit) {
    case "left":
      return `translate3d(${-window.innerWidth * EXIT_DISTANCE}px, ${dy}px, 0) rotate(${-EXIT_TILT}deg)`;
    case "up":
      return `translate3d(${dx}px, ${-window.innerHeight * EXIT_DISTANCE}px, 0)`;
    case "down":
      return `translate3d(${dx}px, ${window.innerHeight * EXIT_DISTANCE}px, 0)`;
  }
};

const StampContent = ({
  direction,
  variant,
}: {
  direction: AimDirection;
  variant: string;
}) => {
  const { label, Icon } = STAMPS[direction];
  if (variant === "A") {
    return (
      <>
        <Icon className="size-10" />
        {label}
      </>
    );
  }
  if (variant === "C") {
    const Arrow = ARROWS[direction];
    return (
      <>
        <Arrow className="size-5" />
        {label}
      </>
    );
  }
  return (
    <>
      <Icon className="size-5" />
      {label}
    </>
  );
};

const STAMP_PLACEMENT: Record<string, string> = {
  A: "fixed top-1/2 left-1/2 z-40 -translate-1/2 flex-col gap-3 rounded-xl px-8 py-5 text-2xl",
  B: "absolute top-4 left-1/2 z-10 -translate-x-1/2 gap-2 rounded-md px-3 py-1 text-lg",
  C: "fixed bottom-16 left-1/2 z-40 -translate-x-1/2 gap-2 rounded-full px-5 py-2 text-lg",
};

interface StampHandle {
  /** Shows what a release would do, at the given opacity. */
  show: (value: Stamp, opacity: number) => void;
}

/**
 * The stamp, with its own state: a change of aim re-renders only the stamp,
 * not the cards. Its own compositing layer lets the opacity change every frame
 * without repainting the page beneath it.
 */
const SwipeStamp = ({
  ref,
  variant,
}: {
  ref: Ref<StampHandle>;
  variant: string;
}) => {
  const [stamp, setStamp] = useState<Stamp>(AT_REST);
  const element = useRef<HTMLDivElement>(null);
  const shown = useRef(stamp);

  useImperativeHandle(
    ref,
    () => ({
      show: (value, opacity) => {
        if (element.current) element.current.style.opacity = String(opacity);
        if (
          value.direction !== shown.current.direction ||
          value.armed !== shown.current.armed
        ) {
          shown.current = value;
          setStamp(value);
        }
      },
    }),
    [],
  );

  return (
    <div
      ref={element}
      aria-hidden
      className={cn(
        "bg-card pointer-events-none flex items-center border-2 font-bold tracking-wide whitespace-nowrap uppercase will-change-[opacity]",
        STAMP_PLACEMENT[variant],
        stamp.armed
          ? "border-primary text-primary"
          : "border-muted-foreground text-muted-foreground",
      )}
      style={{ opacity: 0 }}
    >
      {stamp.direction && (
        <StampContent direction={stamp.direction} variant={variant} />
      )}
    </div>
  );
};

/**
 * Triage Mode: the unread articles one card at a time, newest first. Swipe
 * left to dismiss, right to save for later, down for Not Interested, up to
 * open the source in a new tab and keep the card; the card's own buttons move
 * on to the next card the same way. Every triage offers an Undo, and an
 * article the server lists again after its card left, which is what an Undo
 * does, comes back on top.
 *
 * The swipe down drops the card and opens Not Interested's suggestions in a
 * bottom sheet over the next card. The card stays on top, out of sight, until
 * the sheet closes; the sheet's Undo brings it back into view.
 *
 * The drag writes the card's transform straight to the element once per
 * animation frame and never re-renders the cards, so the card keeps up with
 * the finger on a phone.
 */
const TriageCards = ({ articles }: { articles: ListedArticle[] }) => {
  // Articles whose card has left, and whether the server still lists them.
  const [gone, setGone] = useState<ReadonlyMap<number, Departure>>(
    () => new Map(),
  );
  // The top card is held even once the server stops listing it: a card
  // button changes the article first and moves on after, and Not Interested
  // keeps its suggestions open in between.
  const [top, setTop] = useState<ListedArticle | undefined>(articles[0]);
  const router = useRouter();
  const variant = useVariant(VARIANTS.map(({ key }) => key));
  const notInterested = useNotInterested();
  const [sheetOpen, setSheetOpen] = useState(false);
  // The article swiped down, while its suggestions are open.
  const swipedDown = useRef<ListedArticle>(undefined);

  const topCard = useRef<HTMLDivElement>(null);
  const upcomingCard = useRef<HTMLDivElement>(null);
  const stamp = useRef<StampHandle>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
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

  const hideStamp = () => stamp.current?.show(AT_REST, 0);

  const paint = () => {
    frame.current = null;
    const drag = gesture.current;
    if (!drag || !topCard.current) return;

    const aim = aimOf(drag);
    topCard.current.style.transform = `translate3d(${drag.dx}px, ${drag.dy}px, 0) rotate(${tiltOf(drag)}deg)`;
    // Only a swipe that sends the card away brings the next one forward.
    if (upcomingCard.current) {
      upcomingCard.current.style.transform = upcomingTransform(
        aim.direction === "right" ? 0 : aim.progress,
      );
    }
    stamp.current?.show(
      { direction: aim.direction, armed: aim.armed },
      aim.direction
        ? STAMP_MIN_OPACITY + aim.progress * (1 - STAMP_MIN_OPACITY)
        : 0,
    );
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
    hideStamp();
  };

  /** Flies the top card off and brings the next one forward. */
  const flyOff = (exit: SwipeDirection) => {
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
  };

  /**
   * Flies the top card off and takes it off the stack. `action`, when given,
   * triages the article meanwhile; if it fails, the card comes back on top.
   */
  const leave = async (
    exit: SwipeDirection,
    action?: { run: () => Promise<void>; failureVerb: string },
  ) => {
    const article = current;
    if (!article || leaving.current) return;
    leaving.current = true;
    flyOff(exit);

    const succeeded = action
      ? action.run().then(
          () => true,
          () => false,
        )
      : Promise.resolve(true);
    await new Promise((resolve) => setTimeout(resolve, EXIT_MS));

    leaving.current = false;
    hideStamp();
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

  const swipe = (direction: Exclude<SwipeDirection, "down">) => {
    const article = current;
    if (!article) return;
    const { action, failureVerb } = SWIPES[direction];
    leave(direction, { run: () => action(article), failureVerb });
  };

  /**
   * Drops the top card and opens the suggestions over the next one. The card
   * stays on top until they close, so their Undo can bring it back.
   */
  const swipeDown = () => {
    const article = current;
    if (!article || leaving.current) return;
    leaving.current = true;
    swipedDown.current = article;
    flyOff("down");
    setSheetOpen(true);

    notInterested.mark(article).catch(() => {
      toast.error("An error occurred marking the article as not interested.");
      if (swipedDown.current === article) {
        setSheetOpen(false);
        bringBack();
        return;
      }
      // The sheet has closed and the card has left: put it back on top.
      setGone((previous) => {
        const without = new Map(previous);
        without.delete(article.id);
        return without;
      });
      setTop(article);
    });
  };

  /** Ends the swipe down, so the stack takes drags again. */
  const endSwipeDown = () => {
    swipedDown.current = undefined;
    leaving.current = false;
  };

  /** Brings the card swiped down back into view, on top. */
  const bringBack = () => {
    endSwipeDown();
    springBack();
  };

  const undoNotInterested = async () => {
    await notInterested.undo();
    setSheetOpen(false);
    bringBack();
  };

  // Undo closes the sheet directly, so this runs only when the reader moves
  // on: the article stays Not Interested and its card leaves the stack.
  const onSheetOpenChange = (open: boolean) => {
    setSheetOpen(open);
    const article = swipedDown.current;
    if (open || !article) return;

    endSwipeDown();
    hideStamp();
    router.refresh();
    offerNotInterestedUndo(
      article,
      notInterested.previousStatus ?? article.status,
    );
    setGone((previous) => new Map(previous).set(article.id, "listed"));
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
      // popover or sheet, through the card although they are not on it.
      !event.currentTarget.contains(target) ||
      target.closest(INTERACTIVE)
    ) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = topCard.current.getBoundingClientRect();
    const start = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    gesture.current = {
      start,
      samples: [start],
      width: rect.width,
      height: rect.height,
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
    } else if (aim.direction === "right") {
      openSource();
      springBack();
    } else if (aim.direction === "down") {
      swipeDown();
    } else {
      swipe(aim.direction);
    }
  };

  const onPointerCancel = () => {
    if (!gesture.current) return;
    cancelFrame();
    springBack();
  };

  return (
    <>
      {current ? (
        <div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col">
          {upcoming && (
            <div
              key={upcoming.id}
              ref={upcomingCard}
              inert
              className="absolute inset-0 flex flex-col overflow-hidden rounded-xl will-change-transform [&_[data-slot=card-content]]:flex-1 [&>[data-slot=card]]:flex-1"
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
            className="relative flex flex-1 touch-none flex-col will-change-transform select-none [&_[data-slot=card-content]]:flex-1 [&>[data-slot=card]]:flex-1"
          >
            <ArticleCard
              article={current}
              onAfterDismiss={() => leave("left")}
              onAfterReadLater={() => leave("up")}
              onAfterNotInterested={(previousStatus) => {
                offerNotInterestedUndo(current, previousStatus);
                leave("down");
              }}
            />
          </div>

          {/* Outside the top card, so it stays put while the card moves. */}
          <SwipeStamp ref={stamp} variant={variant} />
        </div>
      ) : (
        <AllCaughtUp />
      )}

      {/* Beside the cards, so it can finish closing once the last card has
          left. */}
      <NotInterestedSheet
        notInterested={notInterested}
        open={sheetOpen}
        onOpenChange={onSheetOpenChange}
        onUndo={undoNotInterested}
      />

      <PrototypeSwitcher variants={VARIANTS} />
    </>
  );
};

export default TriageCards;
