/**
 * What Triage Mode and the article lists share about a swipe: where a drag
 * aims, as pure functions of the drag so far, how fast a card moves, and Read
 * Now. Triage Mode swipes a card four ways; a list swipes it only sideways,
 * so its touches can still scroll the page.
 */

/** The swipes that send Triage Mode's top card away. */
export type SwipeDirection = "left" | "up" | "down";

/** Every swipe, including the one that keeps the card. */
export type AimDirection = SwipeDirection | "right";

/** One pointer position, at `t` milliseconds. */
export interface Sample {
  t: number;
  x: number;
  y: number;
}

/** How far the card has been dragged, how fast, and how big it is. */
export interface Drag {
  dx: number;
  dy: number;
  /** Pixels per millisecond over the last {@link VELOCITY_WINDOW_MS}. */
  vx: number;
  /** Likewise downward, so negative while the card moves up. */
  vy: number;
  width: number;
  height: number;
}

/** What a release right now would do. */
export interface Aim {
  /** The action aimed at, once the drag has gone a few pixels that way. */
  direction: AimDirection | null;
  /** 0 at rest, 1 once a release would commit on distance alone. */
  progress: number;
  /** Whether a release now would commit the swipe. */
  armed: boolean;
}

export const VELOCITY_WINDOW_MS = 80;

/** How long a card takes to fly off, and to spring back to rest. */
export const EXIT_MS = 220;
export const SPRING_BACK_MS = 200;

/** A card leaving sideways flies this many screen widths away. */
export const EXIT_DISTANCE = 1.2;

/** Read Now: opens the article's source in a new tab. */
export const readNow = ({ link }: { link: string }) => {
  window.open(link, "_blank", "noopener,noreferrer");
};

/**
 * A swipe commits past 30% of the card's width, or past 160 px on a card
 * wider than that makes worthwhile.
 */
const MAX_DISTANCE = 160;
const DISTANCE_SHARE = 0.3;

/**
 * A swipe down commits past 20% of the card's height, and never short of
 * 120 px: a reader scrolling a tall card should not mark it by accident.
 */
const MIN_DOWN_DISTANCE = 120;
const DOWN_DISTANCE_SHARE = 0.2;

/** A flick commits a shorter swipe: this fast, and at least this far. */
const FLICK_SPEED = 0.6;
const FLICK_MIN_DISTANCE = 30;

/** Shorter drags aim at nothing, so a wobbly tap shows no stamp. */
const AIM_MIN_DISTANCE = 10;

/** The tilt per card width dragged, and the most it tilts. */
const TILT_PER_WIDTH = 20;
const MAX_TILT = 15;

const velocityOf = (samples: Sample[], axis: "x" | "y") => {
  const last = samples[samples.length - 1];
  const first =
    samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS) ?? last;
  return (last[axis] - first[axis]) / Math.max(1, last.t - first.t);
};

/**
 * Sideways velocity over the samples of the last
 * {@link VELOCITY_WINDOW_MS}, in pixels per millisecond.
 */
export const horizontalVelocityOf = (samples: Sample[]) =>
  velocityOf(samples, "x");

/** Downward velocity over the same window; negative while moving up. */
export const verticalVelocityOf = (samples: Sample[]) =>
  velocityOf(samples, "y");

/**
 * The swipe follows the larger axis of the drag. An upward one commits at the
 * sideways distance, so up feels like left and right; a downward one needs a
 * longer drag.
 */
export const aimOf = ({ dx, dy, vx, vy, width, height }: Drag): Aim => {
  const sideways = Math.abs(dx) >= Math.abs(dy);
  const down = !sideways && dy > 0;

  const [offset, speed] = sideways ? [dx, vx] : [dy, vy];
  const distance = Math.abs(offset);
  const limit = down
    ? Math.max(height * DOWN_DISTANCE_SHARE, MIN_DOWN_DISTANCE)
    : Math.min(width * DISTANCE_SHARE, MAX_DISTANCE);
  const flicked =
    Math.abs(speed) > FLICK_SPEED &&
    distance > FLICK_MIN_DISTANCE &&
    Math.sign(speed) === Math.sign(offset);

  let direction: AimDirection | null = null;
  if (distance > AIM_MIN_DISTANCE) {
    if (sideways) direction = dx < 0 ? "left" : "right";
    else direction = down ? "down" : "up";
  }

  return {
    direction,
    progress: limit > 0 ? Math.min(1, distance / limit) : 1,
    armed: distance > 0 && (distance >= limit || flicked),
  };
};

/**
 * The aim of a drag along the card's width only, for a card in a list, whose
 * vertical touches scroll the page.
 */
export const sidewaysAimOf = (drag: Drag): Aim =>
  aimOf({ ...drag, dy: 0, vy: 0 });

/** The card's tilt in degrees, leaning the way it is dragged. */
export const tiltOf = ({ dx, width }: Pick<Drag, "dx" | "width">) =>
  width > 0
    ? Math.max(-MAX_TILT, Math.min(MAX_TILT, (dx / width) * TILT_PER_WIDTH))
    : 0;
