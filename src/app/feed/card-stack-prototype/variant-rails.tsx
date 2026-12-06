"use client";

// PROTOTYPE (#928) variant B, "Rails": the drag locks to one axis after
// 10 px, so a diagonal can't happen. Sliding the card reveals the action
// behind it; past a fixed 96 px it arms (with a buzz where the phone
// supports it) and only a release past that point commits: no flicks.
// One large card for reading, no stack behind it, a key legend below.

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
  useDrag,
  useStack,
  useTriageKeys,
} from "@/app/feed/card-stack-prototype/shared";
import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";

const THRESHOLD = 96;

const RULE =
  "Axis locks after 10 px. Commits only when released past 96 px on that axis; speed doesn't matter. The action behind the card arms at 96 px.";

const classify = (s: DragState) => {
  const horizontal = s.dx !== 0;
  const d = horizontal ? s.dx : s.dy;
  if (d === 0) return { direction: null, armed: false };
  const direction: Direction = horizontal
    ? d < 0
      ? "left"
      : "right"
    : d < 0
      ? "up"
      : "down";
  return { direction, armed: Math.abs(d) >= THRESHOLD };
};

/** Where the revealed action sits: on the side the card uncovers. */
const REVEAL_POSITION: Record<Direction, string> = {
  left: "right-6 top-1/2 -translate-y-1/2",
  right: "left-6 top-1/2 -translate-y-1/2",
  up: "bottom-6 left-1/2 -translate-x-1/2",
  down: "top-6 left-1/2 -translate-x-1/2",
};

const VariantRails = ({ articles }: { articles: StackArticle[] }) => {
  const stack = useStack(articles);
  const [exit, setExit] = useState<Direction | null>(null);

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
    }, 200);
  };

  const drag = useDrag({
    lockAfter: 10,
    onRelease: (s) => {
      const c = classify(s);
      if (c.armed && c.direction) fling(c.direction, "drag");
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

  useEffect(() => {
    if (c.armed) navigator.vibrate?.(10);
  }, [c.armed]);

  const exitTransform = (direction: Direction) => {
    if (direction === "left") return "translateX(-110vw)";
    if (direction === "right") return "translateX(110vw)";
    return "translateY(110vh)";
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
          <div className="relative min-h-0 flex-1 overflow-hidden px-3">
            {c.direction && (
              <div
                className={cn(
                  "absolute inset-x-3 inset-y-0 rounded-xl border transition-colors",
                  c.armed ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                {(() => {
                  const { Icon, label } = ACTIONS[c.direction];
                  return (
                    <div
                      className={cn(
                        "absolute flex flex-col items-center gap-1 text-sm font-semibold transition-transform",
                        REVEAL_POSITION[c.direction],
                        c.armed && "scale-125",
                      )}
                    >
                      <Icon className="size-6" />
                      {label}
                    </div>
                  );
                })()}
              </div>
            )}

            <div
              key={stack.current.id}
              {...drag.bind}
              className="bg-card absolute inset-x-3 inset-y-0 touch-none rounded-xl border p-6 select-none"
              style={{
                transform: exit
                  ? exitTransform(exit)
                  : `translate(${dx}px, ${dy}px)`,
                transition: drag.state.dragging
                  ? "none"
                  : "transform 200ms ease-out",
              }}
            >
              <CardFace article={stack.current} large />
            </div>
          </div>

          <div className="text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-1 px-3 pt-1 pb-16 text-xs">
            {(["left", "right", "up", "down"] as Direction[]).map(
              (direction) => {
                const arrow = { left: "←", right: "→", up: "↑", down: "↓" }[
                  direction
                ];
                return (
                  <span key={direction} className="flex items-center gap-1">
                    {arrow} {ACTIONS[direction].label}
                    <KeyHint>{ACTIONS[direction].key}</KeyHint>
                  </span>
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

export default VariantRails;
