"use client";

import {
  type Drag,
  horizontalVelocityOf,
  type Sample,
  verticalVelocityOf,
} from "@/components/article/swipe/swipe";
import { type PointerEvent, type RefObject, useEffect, useRef } from "react";

/** A drag in progress: where it started and the latest pointer positions. */
interface TrackedDrag extends Drag {
  start: Sample;
  samples: Sample[];
  /** Whether the drag holds the pointer, once it has moved far enough. */
  captured: boolean;
}

/**
 * The pointer positions a drag keeps, enough to cover the velocity window
 * at any pointer event rate a phone reports.
 */
const KEPT_SAMPLES = 10;

/**
 * How far a finger moves before the drag takes it. A tap that never gets this
 * far keeps its click on whatever it pressed: a captured pointer would send
 * the click to the element holding the handlers instead. A mouse is taken at
 * once, or a quick drag off the card would let go where the card never hears.
 */
const CAPTURE_DISTANCE = 10;

/**
 * A finger lifted where it last moved, longer ago than this, had stopped: its
 * release counts toward the drag's speed, which then falls toward 0.
 */
const STILL_MS = 32;

/** Presses on these work as they would anywhere, and never start a drag. */
const INTERACTIVE = "button, a, input, textarea, select, [role='button']";

interface SwipeOptions {
  /** Whether this press may start a drag, past the checks every swipe makes. */
  canStart: (event: PointerEvent<HTMLElement>) => boolean;
  onStart?: () => void;
  /** Paints the drag so far, at most once per animation frame. */
  onDrag: (drag: Drag) => void;
  /**
   * The pointer lifted: the drag is over. `drag` holds the speed at release,
   * for the card to carry on from.
   */
  onRelease: (drag: Drag) => void;
  /** The browser took the pointer, to scroll for instance. */
  onCancel: () => void;
}

/**
 * Follows a drag of `card` by its pointer handlers, which go on the card or an
 * element around it. Presses on the card's buttons and links, and on portals
 * such as popovers that React bubbles through it, never start one.
 */
export const useSwipe = (
  card: RefObject<HTMLElement | null>,
  { canStart, onStart, onDrag, onRelease, onCancel }: SwipeOptions,
) => {
  const tracked = useRef<TrackedDrag | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const cancelFrame = () => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  };

  const paint = () => {
    frame.current = null;
    if (tracked.current) onDrag(tracked.current);
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const target = event.target as Element;
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !card.current ||
      !event.currentTarget.contains(target) ||
      target.closest(INTERACTIVE) ||
      !canStart(event)
    ) {
      return;
    }

    const rect = card.current.getBoundingClientRect();
    const start = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    tracked.current = {
      start,
      samples: [start],
      width: rect.width,
      height: rect.height,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
      captured: event.pointerType !== "touch",
    };
    if (tracked.current.captured) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    onStart?.();
  };

  const follow = (drag: TrackedDrag, sample: Sample) => {
    drag.samples = [...drag.samples.slice(-KEPT_SAMPLES), sample];
    drag.dx = sample.x - drag.start.x;
    drag.dy = sample.y - drag.start.y;
    drag.vx = horizontalVelocityOf(drag.samples);
    drag.vy = verticalVelocityOf(drag.samples);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const drag = tracked.current;
    if (!drag) return;

    follow(drag, { t: event.timeStamp, x: event.clientX, y: event.clientY });
    if (!drag.captured && Math.hypot(drag.dx, drag.dy) > CAPTURE_DISTANCE) {
      // Keeps the moves coming once the finger leaves the card.
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.captured = true;
    }
    if (frame.current === null) frame.current = requestAnimationFrame(paint);
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const drag = tracked.current;
    if (!drag) return;
    cancelFrame();
    tracked.current = null;

    // A lift where the finger last moved, right after, keeps the speed it
    // had; one after a pause, or somewhere else, counts as a move.
    const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    const last = drag.samples[drag.samples.length - 1];
    if (
      sample.x !== last.x ||
      sample.y !== last.y ||
      sample.t - last.t > STILL_MS
    ) {
      follow(drag, sample);
    }
    // Paints where the finger lifted, so the card leaves from there.
    onDrag(drag);
    onRelease(drag);
  };

  const onPointerCancel = () => {
    if (!tracked.current) return;
    cancelFrame();
    tracked.current = null;
    onCancel();
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
};
