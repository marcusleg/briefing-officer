"use client";

import {
  type Drag,
  type Sample,
  velocityOf,
} from "@/components/article/swipe/swipe";
import { type PointerEvent, useEffect, useRef } from "react";

/** A drag in progress: where it started and the finger's latest positions. */
interface TrackedDrag extends Drag {
  startX: number;
  samples: Sample[];
  /** Whether the drag holds the pointer, once it has moved far enough. */
  captured: boolean;
}

/**
 * The finger positions a drag keeps, enough to cover the velocity window
 * at any pointer event rate a phone reports.
 */
const KEPT_SAMPLES = 10;

/**
 * How far sideways a finger moves before the drag takes it. A tap that never
 * gets this far keeps its click on whatever it pressed: a captured pointer
 * would send the click to the element holding the handlers instead.
 */
const CAPTURE_DISTANCE = 10;

/**
 * A finger lifted where it last moved, longer ago than this, had stopped: its
 * release counts toward the drag's speed, which then falls toward 0.
 */
const STILL_MS = 32;

/** Presses on these work as they would anywhere, and never start a drag. */
const INTERACTIVE = "button, a, input, textarea, select, [role='button']";

const sampleOf = (event: PointerEvent): Sample => ({
  t: event.timeStamp,
  x: event.clientX,
});

interface SwipeOptions {
  /** Whether a press may start a drag now. */
  canStart: () => boolean;
  onStart: () => void;
  /** Paints the drag so far, at most once per animation frame. */
  onDrag: (drag: Drag) => void;
  /**
   * The finger lifted: the drag is over. `drag` holds the speed at release,
   * for the card to carry on from.
   */
  onRelease: (drag: Drag) => void;
  /** The browser took the finger, to scroll for instance. */
  onCancel: () => void;
}

/**
 * Follows a finger dragging a card sideways, by the pointer handlers it
 * returns for the card. A mouse never drags it. Presses on the card's buttons
 * and links, and on portals such as popovers that React bubbles through it,
 * never start a drag.
 */
export const useSwipe = ({
  canStart,
  onStart,
  onDrag,
  onRelease,
  onCancel,
}: SwipeOptions) => {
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
      event.pointerType !== "touch" ||
      !event.isPrimary ||
      !event.currentTarget.contains(target) ||
      target.closest(INTERACTIVE) ||
      !canStart()
    ) {
      return;
    }

    const start = sampleOf(event);
    tracked.current = {
      startX: start.x,
      samples: [start],
      width: event.currentTarget.getBoundingClientRect().width,
      dx: 0,
      vx: 0,
      captured: false,
    };
    onStart();
  };

  const follow = (drag: TrackedDrag, sample: Sample) => {
    drag.samples = [...drag.samples.slice(-KEPT_SAMPLES), sample];
    drag.dx = sample.x - drag.startX;
    drag.vx = velocityOf(drag.samples);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const drag = tracked.current;
    if (!drag) return;

    follow(drag, sampleOf(event));
    if (!drag.captured && Math.abs(drag.dx) > CAPTURE_DISTANCE) {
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
    const sample = sampleOf(event);
    const last = drag.samples[drag.samples.length - 1];
    if (sample.x !== last.x || sample.t - last.t > STILL_MS) {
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
