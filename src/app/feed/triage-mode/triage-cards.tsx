"use client";

import AllCaughtUp from "@/app/feed/all-caught-up";
import ArticleCard from "@/components/article/article-card";
import { dismiss } from "@/components/article/dismiss-button";
import {
  NotInterestedSheet,
  offerNotInterestedUndo,
  useNotInterested,
} from "@/components/article/not-interested-button";
import {
  type AimDirection,
  aimOf,
  COME_BACK,
  type Drag,
  EXIT_DISTANCE,
  flyOffMotion,
  type Motion,
  move,
  readNow,
  type Release,
  springBackFrom,
  type SwipeDirection,
  tiltOf,
  underway,
} from "@/components/article/swipe/swipe";
import SwipeStamp, {
  type StampAction,
  type StampHandle,
} from "@/components/article/swipe/swipe-stamp";
import { useSwipe } from "@/components/article/swipe/use-swipe";
import { saveForLater } from "@/components/article/toggle-read-later-button";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";

/**
 * Where a card that has left stands: hidden while the server still lists its
 * article, then unlisted once the server stops.
 */
type Departure = "listed" | "unlisted";

/**
 * What each swipe that triages the card right away does. The swipe down
 * opens Not Interested's suggestions instead, and moves on once they close;
 * the swipe right keeps the card.
 */
const SWIPES = {
  left: { action: dismiss, failureVerb: "dismissing" },
  up: { action: saveForLater, failureVerb: "saving for later" },
} as const;

/** The action each swipe aims at, as its stamp names it. */
const ACTIONS: Record<AimDirection, StampAction> = {
  left: "dismiss",
  up: "readLater",
  down: "notInterested",
  right: "readNow",
};

const EXIT_TILT = 25;

/** The card behind the top one waits this much lower and smaller. */
const UPCOMING_OFFSET = 10;
const UPCOMING_SCALE = 0.96;

/**
 * The card behind the top one, moving into place as the drag progresses
 * from 0 to 1.
 */
const upcomingTransform = (progress = 0) =>
  `translate3d(0, ${(1 - progress) * UPCOMING_OFFSET}px, 0) scale(${UPCOMING_SCALE + progress * (1 - UPCOMING_SCALE)})`;

const AT_REST: Release = { dx: 0, dy: 0, vx: 0, vy: 0 };

/**
 * Where a card leaving from `release` flies to, and how. Up or down it
 * travels the screen's height plus its own, so even a card taller than the
 * screen leaves it entirely.
 */
const exitOf = (
  exit: AimDirection,
  { dx, dy, vx, vy }: Release,
  height: number,
): { transform: string; motion: Motion } => {
  const across = window.innerWidth * EXIT_DISTANCE;
  const along = window.innerHeight + height;
  switch (exit) {
    case "left":
      return {
        transform: `translate3d(${-across}px, ${dy}px, 0) rotate(${-EXIT_TILT}deg)`,
        motion: flyOffMotion(across + dx, -vx),
      };
    case "right":
      return {
        transform: `translate3d(${across}px, ${dy}px, 0) rotate(${EXIT_TILT}deg)`,
        motion: flyOffMotion(across - dx, vx),
      };
    case "up":
      return {
        transform: `translate3d(${dx}px, ${-along}px, 0)`,
        motion: flyOffMotion(along + dy, -vy),
      };
    case "down":
      return {
        transform: `translate3d(${dx}px, ${along}px, 0)`,
        motion: flyOffMotion(along - dy, vy),
      };
  }
};

/**
 * Triage Mode: the unread articles one card at a time, newest first. Swipe
 * left to dismiss, up to save for later, down for Not Interested, right to
 * read now: open the source in a new tab and keep the card. The card's own
 * buttons move on to the next card the same way. Every triage offers an
 * Undo, and an article the server lists again after its card left, which is
 * what an Undo does, comes back on top.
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
  const notInterested = useNotInterested();
  const [sheetOpen, setSheetOpen] = useState(false);
  // The article swiped down, until its suggestions close.
  const swipedDown = useRef<ListedArticle>(undefined);

  const topCard = useRef<HTMLDivElement>(null);
  const upcomingCard = useRef<HTMLDivElement>(null);
  const stamp = useRef<StampHandle>(null);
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

  const paint = (drag: Drag) => {
    if (!topCard.current) return;

    const aim = aimOf(drag);
    topCard.current.style.transform = `translate3d(${drag.dx}px, ${drag.dy}px, 0) rotate(${tiltOf(drag)}deg)`;
    // Only a swipe that sends the card away brings the next one forward.
    if (upcomingCard.current) {
      upcomingCard.current.style.transform = upcomingTransform(
        aim.direction === "right" ? 0 : aim.progress,
      );
    }
    stamp.current?.show({
      ...aim,
      action: aim.direction && ACTIONS[aim.direction],
    });
  };

  /** Eases both cards back to where they rest. */
  const springBack = (motion: Motion = COME_BACK) => {
    if (topCard.current) move(topCard.current, "", motion);
    if (upcomingCard.current) {
      move(upcomingCard.current, upcomingTransform(), motion);
    }
    stamp.current?.hide();
  };

  /**
   * Flies the top card off, from where `release` left it and at its speed,
   * and brings the next one forward unless the card is coming back. Resolves
   * once the card is gone.
   */
  const flyOff = (exit: AimDirection, release: Release = AT_REST) => {
    stamp.current?.hide();
    const { transform, motion } = exitOf(
      exit,
      release,
      topCard.current?.offsetHeight ?? 0,
    );
    const gone = topCard.current
      ? move(topCard.current, transform, motion)
      : Promise.resolve();
    if (upcomingCard.current) {
      move(upcomingCard.current, upcomingTransform(exit === "right" ? 0 : 1), {
        duration: motion.duration,
        easing: "ease-out",
      });
    }
    return gone;
  };

  /**
   * Flies the top card off and takes it off the stack. `action`, when given,
   * triages the article meanwhile; if it fails, the card comes back on top.
   */
  const leave = async (
    exit: SwipeDirection,
    action?: { run: () => Promise<void>; failureVerb: string },
    release?: Release,
  ) => {
    const article = current;
    if (!article || leaving.current) return;
    leaving.current = true;
    const gone = flyOff(exit, release);
    await underway();

    const succeeded = action
      ? action.run().then(
          () => true,
          () => false,
        )
      : Promise.resolve(true);
    await gone;

    leaving.current = false;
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

  /**
   * Read Now: flies the card off, opens the source and brings the card back.
   * Opening a tab stalls the page, so it waits until the card is gone.
   */
  const swipeRight = async (drag: Drag) => {
    const article = current;
    if (!article || leaving.current) return;
    leaving.current = true;
    await flyOff("right", drag);
    readNow(article);
    springBack();
    leaving.current = false;
  };

  const swipe = (direction: Exclude<SwipeDirection, "down">, drag: Drag) => {
    const article = current;
    if (!article) return;
    const { action, failureVerb } = SWIPES[direction];
    leave(direction, { run: () => action(article), failureVerb }, drag);
  };

  /**
   * Drops the top card and opens the suggestions over the next one. The card
   * stays on top until they close, so their Undo can bring it back.
   */
  const swipeDown = async (drag: Drag) => {
    const article = current;
    if (!article || leaving.current) return;
    leaving.current = true;
    swipedDown.current = article;
    flyOff("down", drag);
    await underway();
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
    router.refresh();
    offerNotInterestedUndo(
      article,
      notInterested.previousStatus ?? article.status,
    );
    setGone((previous) => new Map(previous).set(article.id, "listed"));
  };

  const swipeHandlers = useSwipe(topCard, {
    canStart: () => !leaving.current,
    onStart: () => {
      if (topCard.current) topCard.current.style.transition = "none";
      if (upcomingCard.current) upcomingCard.current.style.transition = "none";
    },
    onDrag: paint,
    onRelease: (drag) => {
      const aim = aimOf(drag);
      if (!aim.armed || !aim.direction) {
        springBack(springBackFrom(drag));
      } else if (aim.direction === "right") {
        swipeRight(drag);
      } else if (aim.direction === "down") {
        swipeDown(drag);
      } else {
        swipe(aim.direction, drag);
      }
    },
    onCancel: () => springBack(),
  });

  return (
    <>
      {current ? (
        <div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col">
          {upcoming && (
            <div
              key={upcoming.id}
              ref={upcomingCard}
              inert
              className="absolute inset-0 flex flex-col overflow-hidden rounded-xl will-change-transform"
              style={{ transform: upcomingTransform() }}
            >
              <ArticleCard article={upcoming} className="flex-1" />
            </div>
          )}

          <div
            key={current.id}
            ref={topCard}
            data-testid="triage-card"
            {...swipeHandlers}
            className="relative flex flex-1 touch-none flex-col will-change-transform select-none"
          >
            <ArticleCard
              article={current}
              className="flex-1"
              onAfterDismiss={() => leave("left")}
              onAfterReadLater={() => leave("up")}
              onAfterNotInterested={(previousStatus) => {
                offerNotInterestedUndo(current, previousStatus);
                leave("down");
              }}
            />
          </div>

          {/* Outside the top card, so it stays put while the card moves. */}
          <SwipeStamp ref={stamp} />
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
    </>
  );
};

export default TriageCards;
