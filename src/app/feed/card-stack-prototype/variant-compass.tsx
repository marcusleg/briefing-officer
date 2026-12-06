"use client";

// PROTOTYPE (#928) variant C, "Compass": the four actions sit on the four
// edges at all times. The card drags with resistance; a quick flick commits
// even when short, a slow drag needs 35% of the area. Drags near a diagonal
// (30°–60°) do nothing. The card shrinks into the edge it was sent to.
// The next two cards fan out behind; tapping an edge label also acts.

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
  "Resistance while dragging. Angles between 30° and 60° count as diagonal and do nothing. Commits on a flick faster than 0.35 px/ms (at least 25 px), or a slow drag past 35% of the width/height.";

const rubber = (d: number) => d / (1 + Math.abs(d) / 300);

const EDGE_POSITION: Record<Direction, string> = {
  left: "left-0 top-1/2 -translate-y-1/2 [writing-mode:vertical-rl] rotate-180",
  right: "right-0 top-1/2 -translate-y-1/2 [writing-mode:vertical-rl]",
  up: "top-0 left-1/2 -translate-x-1/2",
  down: "bottom-0 left-1/2 -translate-x-1/2",
};

const VariantCompass = ({ articles }: { articles: StackArticle[] }) => {
  const stack = useStack(articles);
  const [exit, setExit] = useState<Direction | null>(null);
  const { measure, width: areaWidth, height: areaHeight } = useAreaSize();

  const classify = (s: DragState) => {
    const width = areaWidth;
    const height = areaHeight;
    const ax = Math.abs(s.dx);
    const ay = Math.abs(s.dy);
    if (Math.hypot(ax, ay) < 12) {
      return { direction: null, armed: false, how: "" } as const;
    }
    const angle = (Math.atan2(ay, ax) * 180) / Math.PI;
    if (angle > 30 && angle < 60) {
      return { direction: "diagonal", armed: false, how: "" } as const;
    }
    const horizontal = angle <= 30;
    const d = horizontal ? s.dx : s.dy;
    const v = horizontal ? s.vx : s.vy;
    const direction: Direction = horizontal
      ? d < 0
        ? "left"
        : "right"
      : d < 0
        ? "up"
        : "down";
    const byFlick =
      Math.abs(v) > 0.35 && Math.abs(d) > 25 && Math.sign(v) === Math.sign(d);
    const byDistance = Math.abs(d) >= (horizontal ? width : height) * 0.35;
    return {
      direction,
      armed: byFlick || byDistance,
      how: byFlick ? "flick" : "drag",
    } as const;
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
    }, 260);
  };

  const drag = useDrag({
    onRelease: (s) => {
      const c = classify(s);
      if (c.armed && c.direction) {
        fling(c.direction, c.how);
      } else {
        drag.reset();
      }
    },
    onTap: () => stack.note("Tap → would open the text summary"),
  });

  useTriageKeys(
    (direction) => fling(direction, "key"),
    () => stack.note("s → would open the text summary"),
  );

  const c = classify(drag.state);
  const aimed = exit ?? (c.direction !== "diagonal" ? c.direction : null);

  const exitTransform = (direction: Direction) => {
    const w = areaWidth / 2;
    const h = areaHeight / 2;
    const to = {
      left: [-w, 0],
      right: [w, 0],
      up: [0, -h],
      down: [0, h],
    }[direction];
    return `translate(${to[0]}px, ${to[1]}px) scale(0.1)`;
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
        <div ref={measure} className="relative mb-14 min-h-0 flex-1">
          {(["left", "right", "up", "down"] as Direction[]).map((direction) => {
            const { label, key } = ACTIONS[direction];
            return (
              <button
                key={direction}
                onClick={() => fling(direction, "edge")}
                className={cn(
                  "absolute z-10 flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors",
                  EDGE_POSITION[direction],
                  aimed === direction
                    ? c.armed || exit
                      ? "bg-primary text-primary-foreground"
                      : "bg-accent text-accent-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {label}
                <KeyHint>{key}</KeyHint>
              </button>
            );
          })}

          <div className="absolute inset-x-9 inset-y-9">
            {stack.upcoming.map((article, i) => (
              <div
                key={article.id}
                className="bg-card absolute inset-0 rounded-xl border p-5"
                style={{
                  transform: `rotate(${i === 0 ? -3 : 3}deg)`,
                  zIndex: -i,
                }}
              >
                <CardFace article={article} />
              </div>
            ))}

            <div
              key={stack.current.id}
              {...drag.bind}
              className={cn(
                "bg-card absolute inset-0 z-[1] touch-none rounded-xl border p-5 select-none",
                drag.state.dragging && "shadow-lg",
                c.direction === "diagonal" && "border-dashed",
              )}
              style={{
                transform: exit
                  ? exitTransform(exit)
                  : `translate(${rubber(drag.state.dx)}px, ${rubber(drag.state.dy)}px)`,
                opacity: exit ? 0 : 1,
                transition: drag.state.dragging
                  ? "none"
                  : "transform 260ms ease-in, opacity 260ms ease-in",
              }}
            >
              <CardFace article={stack.current} />
            </div>
          </div>
        </div>
      ) : (
        <AllCaughtUp onReset={stack.reset} />
      )}
    </div>
  );
};

export default VariantCompass;
