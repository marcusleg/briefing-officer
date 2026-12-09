/**
 * The sideways swipe of a card in a list: where a drag aims, as pure functions
 * of the drag so far, and how the card moves once the finger lets go.
 */

/** One position of the finger across the screen, at `t` milliseconds. */
export interface Sample {
  t: number;
  x: number;
}

/** How far the card has been dragged, how fast, and how wide it is. */
export interface Drag {
  /** How far right the card has been dragged; negative to the left. */
  dx: number;
  /**
   * Pixels per millisecond to the right over the last
   * {@link VELOCITY_WINDOW_MS}.
   */
  vx: number;
  width: number;
}

/** Where a drag left the card, and how fast it was moving. */
export type Release = Pick<Drag, "dx" | "vx">;

/** What a release right now would do. */
export interface Aim {
  /** The side aimed at, once the drag has gone a few pixels that way. */
  direction: "left" | "right" | null;
  /** 0 at rest, 1 once a release would commit on distance alone. */
  progress: number;
  /** Whether a release now would commit the swipe. */
  armed: boolean;
}

const VELOCITY_WINDOW_MS = 80;

/**
 * How long a card takes to fly off, and to spring back to rest. A card
 * released fast takes less.
 */
const EXIT_MS = 220;
const SPRING_BACK_MS = 200;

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

/**
 * Velocity over the samples of the last {@link VELOCITY_WINDOW_MS}, in pixels
 * per millisecond; negative while moving left.
 */
export const velocityOf = (samples: Sample[]) => {
  const last = samples[samples.length - 1];
  const first =
    samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS) ?? last;
  return (last.x - first.x) / Math.max(1, last.t - first.t);
};

export const aimOf = ({ dx, vx, width }: Drag): Aim => {
  const distance = Math.abs(dx);
  const limit = Math.min(width * DISTANCE_SHARE, MAX_DISTANCE);
  const flicked =
    Math.abs(vx) > FLICK_SPEED &&
    distance > FLICK_MIN_DISTANCE &&
    Math.sign(vx) === Math.sign(dx);

  let direction: Aim["direction"] = null;
  if (distance > AIM_MIN_DISTANCE) direction = dx < 0 ? "left" : "right";

  return {
    direction,
    progress: limit > 0 ? Math.min(1, distance / limit) : 1,
    armed: distance > 0 && (distance >= limit || flicked),
  };
};

/** How a card moves from where it stands: a CSS transition. */
export interface Motion {
  duration: number;
  easing: string;
}

/**
 * How a card comes back to rest from where no finger left it: from off
 * screen, after Read Now or a swipe left that keeps it in the list, or once
 * the browser took the finger to scroll.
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
 * Springs a released card back to rest, starting at its release speed and
 * coming to a stop there. A card released moving away from rest carries on a
 * little before it turns back; one released fast toward rest arrives sooner.
 */
export const springBackMotion = ({ dx, vx }: Release): Motion => {
  const distance = Math.abs(dx);
  if (distance < 1) return { duration: SPRING_BACK_MS, easing: "ease-out" };
  const towardRest = -Math.sign(dx) * vx;
  const duration =
    towardRest * SPRING_BACK_MS > 2 * distance
      ? Math.max(MIN_MOTION_MS, (2 * distance) / towardRest)
      : SPRING_BACK_MS;
  const start = Math.max(
    -MAX_OUTWARD_SLOPE,
    Math.min(2, (towardRest * duration) / distance),
  );
  return { duration, easing: easingFrom(start, 0) };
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
