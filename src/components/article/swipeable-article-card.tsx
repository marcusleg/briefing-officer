"use client";

import ArticleCard from "@/components/article/article-card";
import { dismiss, restore } from "@/components/article/dismiss-button";
import {
  COME_BACK,
  EXIT_DISTANCE,
  flyOffMotion,
  type Motion,
  move,
  readNow,
  type Release,
  sidewaysAimOf,
  springBackFrom,
  underway,
} from "@/components/article/swipe/swipe";
import type { StampHandle } from "@/components/article/swipe/swipe-stamp";
import { useSwipe } from "@/components/article/swipe/use-swipe";
import type { ArticleStatus } from "@/generated/prisma/client";
import { isInInbox } from "@/lib/article";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

const COLLAPSE_MS = 200;

/**
 * How long a card swiped away waits for the list to show its article's new
 * status before it comes back regardless.
 */
const SETTLE_MS = 2000;

/** What a swipe left does, by whether the article is in the inbox. */
const SWIPES_LEFT = {
  dismiss: { action: dismiss, failureVerb: "dismissing" },
  restore: { action: restore, failureVerb: "restoring" },
} as const;

/** The cards closing their gap right now. */
let collapsing = 0;

/**
 * Keeps the page from scrolling to hold still what it is anchored to while
 * cards close their gaps. The browser anchors to the first card it sees, so
 * once a card has flown off, to the card below it, and would scroll the page
 * to hold that card still as the gap closes: the cards above would slide down
 * instead of those below sliding up. Returns what lets the page anchor again.
 */
const holdScroll = () => {
  if (collapsing++ === 0) document.body.style.overflowAnchor = "none";
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--collapsing === 0) document.body.style.overflowAnchor = "";
  };
};

/** Where a card flies off to, left or right. */
const offScreen = (side: -1 | 1) =>
  `translate3d(${side * window.innerWidth * EXIT_DISTANCE}px, 0, 0)`;

/**
 * Closes the gap a card leaves in a list that spaces its rows with `gap`,
 * shrinking it to nothing and taking the gap below it along.
 */
const collapse = (row: HTMLElement) => {
  const gap = parseFloat(
    getComputedStyle(row.parentElement ?? row).rowGap || "0",
  );
  row.style.overflow = "hidden";
  row.style.height = `${row.offsetHeight}px`;
  // Lays out the fixed height, so the transition starts from it.
  void row.offsetHeight;
  row.style.transition = `height ${COLLAPSE_MS}ms ease-out, margin-bottom ${COLLAPSE_MS}ms ease-out`;
  row.style.height = "0px";
  row.style.marginBottom = `${-(gap || 0)}px`;
};

/** Undoes {@link collapse}, giving the card its height back at once. */
const uncollapse = (row: HTMLElement) => {
  row.style.height = "";
  row.style.overflow = "";
  row.style.marginBottom = "";
};

interface SwipeableArticleCardProps {
  article: ListedArticle;
  stamp: RefObject<StampHandle | null>;
  /** Whether the list has stopped listing the article since it was swiped. */
  unlisted: boolean;
  /** The card is flying off: the list keeps it until it is gone or back. */
  onLeave: () => void;
  /** The card is back in its place. */
  onReturn: () => void;
  /** The card has closed its gap: the list can let it go. */
  onGone: () => void;
  onClick?: () => void;
  selected?: boolean;
}

/**
 * An article card in a list that swipes sideways on a touch screen: left does
 * what its Dismiss button does, dismiss or restore, and right is Read Now,
 * which opens the source and keeps the card. Vertical touches scroll the page
 * as ever, and a mouse never drags it.
 *
 * A card swiped left flies off while its article changes. If the list then
 * stops listing the article, the card closes its gap; if it still lists it,
 * as Starred and Search do, the card comes back with its new status.
 */
const SwipeableArticleCard = ({
  article,
  stamp,
  unlisted,
  onLeave,
  onReturn,
  onGone,
  onClick,
  selected,
}: SwipeableArticleCardProps) => {
  const row = useRef<HTMLDivElement>(null);
  // From the release of a swipe that commits until the card starts back.
  // A ref, so taking off renders nothing that would hold the card up.
  const flying = useRef(false);
  // The status the article had when swiped left, once it has changed and the
  // card has flown off, until the list shows the change.
  const [awayFrom, setAwayFrom] = useState<ArticleStatus | null>(null);
  // Lets the page anchor its scroll again, while the card closes its gap.
  const releaseScroll = useRef<(() => void) | null>(null);
  const leftAction = isInInbox(article.status) ? "dismiss" : "restore";

  useEffect(() => () => releaseScroll.current?.(), []);

  /** Brings the card back to rest, reopening its gap if it had closed. */
  const springBack = (motion: Motion = COME_BACK) => {
    stamp.current?.hide();
    releaseScroll.current?.();
    releaseScroll.current = null;
    if (!row.current) return;
    move(row.current, "", motion);
    uncollapse(row.current);
  };

  const comeBack = () => {
    springBack();
    flying.current = false;
    setAwayFrom(null);
    onReturn();
  };

  /**
   * Flies the card off to `side` from where the drag left it, at the
   * finger's speed, and resolves once it is gone.
   */
  const flyOff = (side: -1 | 1, { dx, vx }: Release) => {
    stamp.current?.hide();
    const distance = Math.max(0, window.innerWidth * EXIT_DISTANCE - side * dx);
    const motion = flyOffMotion(distance, side * vx);
    return row.current
      ? move(row.current, offScreen(side), motion)
      : Promise.resolve();
  };

  /**
   * Read Now: flies the card off right, opens the source and brings the card
   * back. Opening a tab stalls the page, so it waits until the card is gone.
   */
  const swipeRight = async (release: Release) => {
    flying.current = true;
    await flyOff(1, release);
    readNow(article);
    springBack();
    flying.current = false;
  };

  const swipeLeft = async (release: Release) => {
    const from = article.status;
    const { action, failureVerb } = SWIPES_LEFT[leftAction];
    flying.current = true;
    const gone = flyOff(-1, release);
    await underway();
    // Without its row, the card has gone with a refresh that dropped the
    // article: asking the list to keep it would bring it back for good.
    if (row.current) onLeave();

    const [succeeded] = await Promise.all([
      action(article).then(
        () => true,
        () => false,
      ),
      gone,
    ]);
    if (succeeded) {
      setAwayFrom(from);
      return;
    }
    comeBack();
    toast.error(`An error occurred ${failureVerb} the article.`);
  };

  const swipeHandlers = useSwipe(row, {
    canStart: (event) => event.pointerType === "touch" && !flying.current,
    onStart: () => {
      if (row.current) row.current.style.transition = "none";
    },
    onDrag: (drag) => {
      const aim = sidewaysAimOf(drag);
      if (row.current) {
        row.current.style.transform = `translate3d(${drag.dx}px, 0, 0)`;
      }
      stamp.current?.show({
        ...aim,
        action:
          aim.direction === "left"
            ? leftAction
            : aim.direction === "right"
              ? "readNow"
              : null,
      });
    },
    onRelease: (drag) => {
      const aim = sidewaysAimOf(drag);
      if (aim.armed && aim.direction === "left") swipeLeft(drag);
      else if (aim.armed && aim.direction === "right") {
        swipeRight(drag);
      } else {
        // The card moves only sideways, whatever the finger did.
        springBack(springBackFrom({ ...drag, dy: 0, vy: 0 }));
      }
    },
    onCancel: () => springBack(),
  });

  const settle = useEffectEvent(comeBack);
  const forget = useEffectEvent(onGone);

  // Once the article has changed, the list shows where it stands: gone from
  // the list, or still there with its new status. An article listed again
  // while its card closes the gap, after an Undo, brings the card back.
  useEffect(() => {
    if (awayFrom === null) return;

    if (unlisted) {
      if (row.current && !releaseScroll.current) {
        releaseScroll.current = holdScroll();
        collapse(row.current);
      }
      const timer = setTimeout(() => forget(), COLLAPSE_MS);
      return () => clearTimeout(timer);
    }
    const shown = releaseScroll.current !== null || article.status !== awayFrom;
    const timer = setTimeout(() => settle(), shown ? 0 : SETTLE_MS);
    return () => clearTimeout(timer);
  }, [awayFrom, unlisted, article.status]);

  return (
    <div
      ref={row}
      data-testid="swipeable-card"
      {...swipeHandlers}
      className="mx-auto w-full max-w-4xl touch-pan-y touch-pinch-zoom"
    >
      <ArticleCard article={article} onClick={onClick} selected={selected} />
    </div>
  );
};

export default SwipeableArticleCard;
