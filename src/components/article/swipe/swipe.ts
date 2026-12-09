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

/**
 * How long a card takes to fly off, and to spring back to rest. A card
 * released fast takes less.
 */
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

/** Where the drag left a card, and how fast it was moving. */
export type Release = Pick<Drag, "dx" | "dy" | "vx" | "vy">;

/** How a card moves from where it stands: a CSS transition. */
export interface Motion {
  duration: number;
  easing: string;
}

/**
 * How a card comes back to rest from where no finger left it: from off
 * screen after Read Now, or once the browser took the pointer to scroll.
 */
export const COME_BACK: Motion = { duration: 260, easing: "ease-out" };

/** The shortest a released card takes to reach where it goes. */
const MIN_MOTION_MS = 60;

/**
 * The most a card springing back overshoots the other way, as the ratio of
 * its release speed to the speed that would bring it back in
 * {@link SPRING_BACK_MS}: a fast flick away from rest that didn't commit.
 */
const MAX_OUTWARD_SLOPE = 4;

/**
 * An easing whose speed starts at `start` and ends at `end` times the
 * transition's average speed. Its control points sit at a third and two
 * thirds of the time, so progress is a polynomial of time and its slopes at
 * the ends are exactly `start` and `end`. When `start` and `end` average 1,
 * the speed changes evenly in between.
 */
const easingFrom = (start: number, end: number) =>
  `cubic-bezier(0.333, ${round(start / 3)}, 0.667, ${round(1 - end / 3)})`;

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Flies a released card `distance` pixels off screen, leaving at `speed`, its
 * release speed toward where it goes in pixels per millisecond. A slow card
 * speeds up as it goes; one released faster than it would leave in
 * {@link EXIT_MS} keeps its speed and leaves sooner.
 */
export const flyOffMotion = (distance: number, speed: number): Motion => {
  const toward = Math.max(0, speed);
  const duration =
    toward * EXIT_MS > distance
      ? Math.max(MIN_MOTION_MS, distance / toward)
      : EXIT_MS;
  const start = distance > 0 ? Math.min(2, (toward * duration) / distance) : 0;
  return { duration, easing: easingFrom(start, 2 - start) };
};

/**
 * Springs a released card back to rest, `distance` pixels away, starting at
 * `speed`, its release speed toward rest in pixels per millisecond, and coming
 * to a stop there. A card released moving away from rest carries on a little
 * before it turns back; one released fast toward rest arrives sooner.
 */
export const springBackMotion = (distance: number, speed: number): Motion => {
  if (distance < 1) return { duration: SPRING_BACK_MS, easing: "ease-out" };
  const duration =
    speed * SPRING_BACK_MS > 2 * distance
      ? Math.max(MIN_MOTION_MS, (2 * distance) / speed)
      : SPRING_BACK_MS;
  const start = Math.max(
    -MAX_OUTWARD_SLOPE,
    Math.min(2, (speed * duration) / distance),
  );
  return { duration, easing: easingFrom(start, 0) };
};

/**
 * How a card released at `release` springs back to rest: from the finger's
 * speed toward rest, along the straight line there.
 */
export const springBackFrom = ({ dx, dy, vx, vy }: Release) => {
  const distance = Math.hypot(dx, dy);
  const towardRest = distance > 0 ? -(vx * dx + vy * dy) / distance : 0;
  return springBackMotion(distance, towardRest);
};

/** One animation frame on a 60 Hz screen. */
const FRAME_MS = 16;

/**
 * Moves `element` to `transform` by `motion`, starting from where it stands
 * now, even if the browser has not painted that yet. The motion starts one
 * frame in, so its first frame already moves the card on instead of drawing
 * it once more where it stands. Resolves once it has arrived.
 */
export const move = (
  element: HTMLElement,
  transform: string,
  { duration, easing }: Motion,
) => {
  // Settles the current transform as the start of the transition.
  void getComputedStyle(element).transform;
  element.style.transition = `transform ${duration}ms ${easing} -${FRAME_MS}ms`;
  element.style.transform = transform;
  return new Promise<void>((resolve) => setTimeout(resolve, duration));
};

/**
 * Resolves once the browser has drawn the first frame of a move just started,
 * two animation frames on. From then on it moves the card by itself, however
 * busy the page is; before, anything slow holds the card where the finger
 * left it. So whatever a swipe sets off waits at least for this.
 */
export const underway = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
