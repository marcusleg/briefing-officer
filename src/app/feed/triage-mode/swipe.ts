/**
 * The swipe gesture of Triage Mode, as pure functions of the drag so far.
 * A swipe left dismisses the top card, a swipe right saves it for later, and a
 * swipe up opens its source and keeps the card.
 */

/** The swipes that send the top card away. */
export type SwipeDirection = "left" | "right";

/** Every swipe, including the one that keeps the card. */
export type AimDirection = SwipeDirection | "up";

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

/**
 * A swipe commits past 30% of the card's width, or past 160 px on a card
 * wider than that makes worthwhile.
 */
const MAX_DISTANCE = 160;
const DISTANCE_SHARE = 0.3;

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
 * The swipe follows the larger axis of the drag. Sideways swipes dismiss or
 * save, an upward one opens the source; a downward drag aims at nothing and
 * springs back. Both axes commit at the same distance, so up feels like
 * left and right.
 */
export const aimOf = ({ dx, dy, vx, vy, width }: Drag): Aim => {
  const sideways = Math.abs(dx) >= Math.abs(dy);
  if (!sideways && dy > 0) {
    return { direction: null, progress: 0, armed: false };
  }

  const [offset, speed] = sideways ? [dx, vx] : [dy, vy];
  const distance = Math.abs(offset);
  const limit = Math.min(width * DISTANCE_SHARE, MAX_DISTANCE);
  const flicked =
    Math.abs(speed) > FLICK_SPEED &&
    distance > FLICK_MIN_DISTANCE &&
    Math.sign(speed) === Math.sign(offset);

  let direction: AimDirection | null = null;
  if (distance > AIM_MIN_DISTANCE) {
    direction = sideways ? (dx < 0 ? "left" : "right") : "up";
  }

  return {
    direction,
    progress: limit > 0 ? Math.min(1, distance / limit) : 1,
    armed: distance > 0 && (distance >= limit || flicked),
  };
};

/** The card's tilt in degrees, leaning the way it is dragged. */
export const tiltOf = ({ dx, width }: Pick<Drag, "dx" | "width">) =>
  width > 0
    ? Math.max(-MAX_TILT, Math.min(MAX_TILT, (dx / width) * TILT_PER_WIDTH))
    : 0;
