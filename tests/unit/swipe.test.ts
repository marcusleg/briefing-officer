import {
  aimOf,
  flyOffMotion,
  horizontalVelocityOf,
  type Motion,
  springBackMotion,
  tiltOf,
  verticalVelocityOf,
} from "@/components/article/swipe/swipe";
import { describe, expect, it } from "vitest";

const drag = { dx: 0, dy: 0, vx: 0, vy: 0, width: 400, height: 500 };

describe("aimOf", () => {
  it("commits a swipe past 30% of the card's width", () => {
    expect(aimOf({ ...drag, dx: -119 }).armed).toBe(false);
    expect(aimOf({ ...drag, dx: -120 })).toEqual({
      direction: "left",
      progress: 1,
      armed: true,
    });
  });

  it("never needs more than 160 px on a wide card", () => {
    expect(aimOf({ ...drag, width: 900, dx: 160 })).toEqual({
      direction: "right",
      progress: 1,
      armed: true,
    });
  });

  it("commits a short flick that went at least 30 px its own way", () => {
    expect(aimOf({ ...drag, dx: 31, vx: 0.7 }).armed).toBe(true);
    expect(aimOf({ ...drag, dx: 29, vx: 0.7 }).armed).toBe(false);
    expect(aimOf({ ...drag, dx: 31, vx: 0.5 }).armed).toBe(false);
    expect(aimOf({ ...drag, dx: 31, vx: -0.7 }).armed).toBe(false);
  });

  it("aims at nothing for a drag of 10 px or less", () => {
    expect(aimOf({ ...drag, dx: 10 }).direction).toBeNull();
    expect(aimOf({ ...drag, dx: 11 }).direction).toBe("right");
  });

  it("reports progress toward the distance that commits", () => {
    expect(aimOf({ ...drag, dx: 60 }).progress).toBeCloseTo(0.5);
  });

  it("aims down on a mostly downward drag, past 20% of the card's height", () => {
    const tall = { ...drag, height: 1000 };
    expect(aimOf({ ...tall, dy: 199 }).armed).toBe(false);
    expect(aimOf({ ...tall, dx: 150, dy: 200 })).toEqual({
      direction: "down",
      progress: 1,
      armed: true,
    });
    expect(aimOf({ ...tall, dy: 100 }).progress).toBeCloseTo(0.5);
  });

  it("never commits a swipe down short of 120 px", () => {
    expect(aimOf({ ...drag, dy: 119 }).armed).toBe(false);
    expect(aimOf({ ...drag, dy: 120 }).armed).toBe(true);
  });

  it("commits a short downward flick", () => {
    expect(aimOf({ ...drag, dy: 31, vy: 0.7 }).armed).toBe(true);
    expect(aimOf({ ...drag, dy: 31, vy: -0.7 }).armed).toBe(false);
    expect(aimOf({ ...drag, dy: 10 }).direction).toBeNull();
  });

  it("aims up on a mostly upward drag, committing like a sideways one", () => {
    expect(aimOf({ ...drag, dy: -119 }).armed).toBe(false);
    expect(aimOf({ ...drag, dy: -120 })).toEqual({
      direction: "up",
      progress: 1,
      armed: true,
    });
    expect(aimOf({ ...drag, dy: -31, vy: -0.7 }).armed).toBe(true);
    expect(aimOf({ ...drag, dy: -31, vy: 0.7 }).armed).toBe(false);
    expect(aimOf({ ...drag, dy: -10 }).direction).toBeNull();
  });
});

describe("tiltOf", () => {
  it("leans 20° per card width dragged, at most 15°", () => {
    expect(tiltOf({ dx: 100, width: 400 })).toBe(5);
    expect(tiltOf({ dx: -400, width: 400 })).toBe(-15);
  });
});

describe("horizontalVelocityOf", () => {
  it("measures over the last 80 ms only", () => {
    const samples = [
      { t: 0, x: 0, y: 0 },
      { t: 100, x: 10, y: 0 },
      { t: 180, x: 90, y: 40 },
    ];

    expect(horizontalVelocityOf(samples)).toBe(1);
  });
});

describe("verticalVelocityOf", () => {
  it("is negative while moving up", () => {
    const samples = [
      { t: 20, x: 0, y: 100 },
      { t: 100, x: 0, y: 60 },
    ];

    expect(verticalVelocityOf(samples)).toBe(-0.5);
  });
});

/**
 * The speeds a motion over `distance` pixels starts and ends at, in pixels
 * per millisecond, read off its cubic-bezier easing.
 */
const speedsOf = ({ duration, easing }: Motion, distance: number) => {
  const [x1, y1, x2, y2] = easing
    .slice(easing.indexOf("(") + 1, -1)
    .split(",")
    .map(Number);
  const average = distance / duration;
  return {
    start: (y1 / x1) * average,
    end: ((1 - y2) / (1 - x2)) * average,
  };
};

describe("flyOffMotion", () => {
  it("leaves a card at the speed it was released at", () => {
    const motion = flyOffMotion(440, 1);

    expect(motion.duration).toBe(220);
    expect(speedsOf(motion, 440).start).toBeCloseTo(1, 2);
    expect(speedsOf(motion, 440).end).toBeCloseTo(3, 1);
  });

  it("speeds up a card released still", () => {
    const motion = flyOffMotion(400, 0);

    expect(motion.duration).toBe(220);
    expect(speedsOf(motion, 400).start).toBe(0);
  });

  it("keeps the speed of a card released fast, and leaves sooner", () => {
    const motion = flyOffMotion(400, 4);

    expect(motion.duration).toBe(100);
    expect(speedsOf(motion, 400).start).toBeCloseTo(4, 1);
    expect(speedsOf(motion, 400).end).toBeCloseTo(4, 1);
  });

  it("never turns back a card released moving away from where it goes", () => {
    expect(speedsOf(flyOffMotion(400, -1), 400).start).toBe(0);
  });
});

describe("springBackMotion", () => {
  it("starts at the release speed and comes to a stop at rest", () => {
    const motion = springBackMotion(100, 0.25);

    expect(motion.duration).toBe(200);
    expect(speedsOf(motion, 100).start).toBeCloseTo(0.25, 2);
    expect(speedsOf(motion, 100).end).toBe(0);
  });

  it("brings a card released fast toward rest back sooner", () => {
    const motion = springBackMotion(100, 2);

    expect(motion.duration).toBe(100);
    expect(speedsOf(motion, 100).start).toBeCloseTo(2, 1);
  });

  it("carries a card released moving away a little further first", () => {
    const motion = springBackMotion(100, -0.25);

    expect(speedsOf(motion, 100).start).toBeCloseTo(-0.25, 2);
    expect(speedsOf(springBackMotion(20, -5), 20).start).toBeCloseTo(-0.4, 1);
  });
});
