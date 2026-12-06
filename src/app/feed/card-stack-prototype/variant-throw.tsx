"use client";

// PROTOTYPE (#928) variant A, "Throw": the card follows the finger freely and
// tilts; the larger axis at release picks the direction; a long drag or a
// fast flick commits. Stamp on the card, round buttons below.

import {
  ACTIONS,
  AllCaughtUp,
  CardFace,
  type Direction,
  type DragState,
  KeyHint,
  openSource,
  type StackArticle,
  StateReadout,
  useAreaSize,
  useDrag,
  useStack,
  useTriageKeys,
} from "@/app/feed/card-stack-prototype/shared";
import { cn } from "@/lib/utils";
import { useState } from "react";

const RULE =
  "Free drag with tilt. Direction = larger axis at release. Commits past 30% of the width (←/→) or 20% of the height (↑/↓), or on a flick faster than 0.6 px/ms that went at least 30 px.";

const VariantThrow = ({ articles }: { articles: StackArticle[] }) => {
  const stack = useStack(articles);
  const [exit, setExit] = useState<Direction | null>(null);
  const { measure, width: areaWidth, height: areaHeight } = useAreaSize();

  const classify = (s: DragState) => {
    const width = areaWidth;
    const height = areaHeight;
    const horizontal = Math.abs(s.dx) >= Math.abs(s.dy);
    const d = horizontal ? s.dx : s.dy;
    const v = horizontal ? s.vx : s.vy;
    const limit = horizontal ? width * 0.3 : height * 0.2;
    const direction: Direction = horizontal
      ? d < 0
        ? "left"
        : "right"
      : d < 0
        ? "up"
        : "down";
    const byDistance = Math.abs(d) >= limit;
    const byFlick =
      Math.abs(v) > 0.6 && Math.abs(d) > 30 && Math.sign(v) === Math.sign(d);
    return {
      direction: Math.abs(d) > 10 ? direction : null,
      progress: Math.min(1, Math.abs(d) / limit),
      armed: byDistance || byFlick,
      how: byDistance ? "drag" : "flick",
    };
  };

  const fling = (direction: Direction, how: string) => {
    const article = stack.current;
    if (!article || exit) return;
    if (direction === "up") {
      openSource(article);
      stack.commit("up", how);
      drag.reset();
      return;
    }
    setExit(direction);
    setTimeout(() => {
      stack.commit(direction, how);
      setExit(null);
      drag.reset();
    }, 220);
  };

  const drag = useDrag({
    onRelease: (s) => {
      const c = classify(s);
      if (c.armed && c.direction) fling(c.direction, c.how);
      else drag.reset();
    },
    onTap: () => stack.note("Tap → would open the text summary"),
  });

  useTriageKeys(
    (direction) => fling(direction, "key"),
    () => stack.note("s → would open the text summary"),
  );

  const c = classify(drag.state);
  const { dx, dy } = drag.state;

  const exitTransform = (direction: Direction) => {
    const w = typeof window === "undefined" ? 800 : window.innerWidth;
    const h = typeof window === "undefined" ? 800 : window.innerHeight;
    if (direction === "left")
      return `translate(${-w * 1.2}px, ${dy}px) rotate(-25deg)`;
    if (direction === "right")
      return `translate(${w * 1.2}px, ${dy}px) rotate(25deg)`;
    return `translate(${dx}px, ${h * 1.2}px)`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pt-3">
      <StateReadout
        drag={drag.state}
        aimed={c.direction}
        armed={c.armed}
        rule={RULE}
        log={stack.log}
        onReset={stack.reset}
      />

      {stack.current ? (
        <>
          <div ref={measure} className="relative min-h-0 flex-1 px-4">
            {stack.upcoming
              .slice()
              .reverse()
              .map((article, i, list) => {
                const depth = list.length - i;
                const lift = depth === 1 ? c.progress : 0;
                return (
                  <div
                    key={article.id}
                    className="bg-card absolute inset-x-4 inset-y-0 rounded-xl border p-5"
                    style={{
                      transform: `translateY(${(depth - lift) * 10}px) scale(${1 - (depth - lift) * 0.04})`,
                    }}
                  >
                    <CardFace article={article} />
                  </div>
                );
              })}

            <div
              key={stack.current.id}
              {...drag.bind}
              className={cn(
                "bg-card absolute inset-x-4 inset-y-0 cursor-grab touch-none rounded-xl border p-5 select-none",
                drag.state.dragging && "cursor-grabbing shadow-lg",
              )}
              style={{
                transform: exit
                  ? exitTransform(exit)
                  : `translate(${dx}px, ${dy}px) rotate(${Math.max(-15, Math.min(15, dx / 20))}deg)`,
                transition: drag.state.dragging
                  ? "none"
                  : "transform 220ms ease-out",
              }}
            >
              <CardFace article={stack.current} />

              {c.direction && (
                <div
                  className={cn(
                    "absolute top-6 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border-2 px-3 py-1 text-lg font-bold tracking-wide uppercase",
                    c.armed
                      ? "border-primary text-primary bg-card"
                      : "border-muted-foreground text-muted-foreground bg-card",
                  )}
                  style={{ opacity: 0.3 + c.progress * 0.7 }}
                >
                  {(() => {
                    const { Icon, label } = ACTIONS[c.direction];
                    return (
                      <>
                        <Icon className="size-5" />
                        {label}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-center gap-4 pt-2 pb-16">
            {(["down", "left", "right", "up"] as Direction[]).map(
              (direction) => {
                const { Icon, label, key } = ACTIONS[direction];
                return (
                  <button
                    key={direction}
                    aria-label={label}
                    onClick={() => fling(direction, "button")}
                    className="hover:border-primary hover:text-primary flex size-14 flex-col items-center justify-center gap-0.5 rounded-full border transition-colors"
                  >
                    <Icon className="size-5" />
                    <KeyHint>{key}</KeyHint>
                  </button>
                );
              },
            )}
          </div>
        </>
      ) : (
        <AllCaughtUp onReset={stack.reset} />
      )}
    </div>
  );
};

export default VariantThrow;
