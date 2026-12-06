"use client";

// PROTOTYPE (#928) variant A2, "Throw, list card": A's gesture with the
// article list's card look and width (max-w-4xl, height from content). The
// drag writes the transform straight to the element once per animation
// frame; React re-renders only when the aimed action changes.

import {
  type Act,
  Controls,
  type ControlsKind,
  ListFooterActions,
} from "@/app/feed/card-stack-prototype/controls";
import {
  ACTIONS,
  AllCaughtUp,
  type Direction,
  openSource,
  type StackArticle,
  useStack,
  useTriageKeys,
} from "@/app/feed/card-stack-prototype/shared";
import IntlRelativeTime from "@/components/intl-relative-time";
import FeedIcon from "@/components/navigation/feed-icon";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ClockIcon } from "lucide-react";
import { useRef, useState } from "react";

const RULE =
  "Free drag with tilt. Direction = larger axis at release. Tilt scales with the card's width. Commits past 30% of the card's width but at most 160 px (←/→), or 20% of its height but at least 120 px (↑/↓), or on a flick faster than 0.6 px/ms that went at least 30 px.";

interface Aim {
  direction: Direction | null;
  armed: boolean;
}

const classify = (
  dx: number,
  dy: number,
  vx: number,
  vy: number,
  width: number,
  height: number,
) => {
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const d = horizontal ? dx : dy;
  const v = horizontal ? vx : vy;
  const limit = horizontal
    ? Math.min(width * 0.3, 160)
    : Math.max(120, height * 0.2);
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

/** The list's article card without its action footer. */
const ListCard = ({
  article,
  footer,
}: {
  article: StackArticle;
  /** Replaces the reading-time footer; false drops the footer. */
  footer?: React.ReactNode | false;
}) => (
  <Card className="h-full min-h-0 gap-4 py-4 md:gap-6 md:py-6">
    <CardHeader className="px-4 md:px-6">
      <div className="mb-4 flex items-center gap-2 text-base">
        <FeedIcon
          feedId={article.feedId}
          hasIcon={article.hasIcon}
          iconCheckedAt={
            article.iconCheckedAt ? new Date(article.iconCheckedAt) : null
          }
          paused={false}
        />
        <span className="text-muted-foreground truncate font-semibold tracking-wide uppercase">
          {article.feedTitle}
        </span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground whitespace-nowrap">
          <IntlRelativeTime date={new Date(article.publishedAt)} />
        </span>
      </div>
      <h2 className="text-2xl leading-tight font-semibold tracking-tight text-balance wrap-break-word">
        {article.title}
      </h2>
    </CardHeader>
    <CardContent className="min-h-0 flex-1 overflow-hidden px-4 md:px-6">
      <p className="text-prose text-base wrap-anywhere">
        {article.lead ?? "No lead yet."}
      </p>
    </CardContent>
    {footer ? (
      <CardFooter className="flex-col gap-3 border-t px-4 md:flex md:flex-row md:items-center md:gap-2 md:px-6">
        {footer}
      </CardFooter>
    ) : (
      footer !== false &&
      article.readingTime && (
        <CardFooter className="text-muted-foreground gap-1 border-t px-4 text-sm md:px-6">
          <ClockIcon className="size-4" />
          {article.readingTime}
        </CardFooter>
      )
    )}
  </Card>
);

interface Gesture {
  x: number;
  y: number;
  t: number;
  samples: { t: number; x: number; y: number }[];
  width: number;
  height: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
}

const VariantThrowCard = ({
  articles,
  controls = "footer",
}: {
  articles: StackArticle[];
  controls?: ControlsKind;
}) => {
  const stack = useStack(articles);
  const [aim, setAim] = useState<Aim>({ direction: null, armed: false });
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLDivElement>(null);
  const stamp = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const aimed = useRef<Aim>({ direction: null, armed: false });
  const busy = useRef(false);

  const setAimed = (value: Aim) => {
    if (
      value.direction !== aimed.current.direction ||
      value.armed !== aimed.current.armed
    ) {
      aimed.current = value;
      setAim(value);
    }
  };

  const paint = () => {
    frame.current = null;
    const g = gesture.current;
    if (!g || !card.current) return;
    const c = classify(g.dx, g.dy, g.vx, g.vy, g.width, g.height);
    const rotation = Math.max(-15, Math.min(15, (g.dx / g.width) * 20));
    card.current.style.transform = `translate3d(${g.dx}px, ${g.dy}px, 0) rotate(${rotation}deg)`;
    if (next.current) {
      next.current.style.transform = `translate3d(0, ${(1 - c.progress) * 10}px, 0) scale(${0.96 + c.progress * 0.04})`;
    }
    if (stamp.current) {
      stamp.current.style.opacity = c.direction
        ? String(0.3 + c.progress * 0.7)
        : "0";
    }
    if (readout.current) {
      readout.current.textContent = `dx ${Math.round(g.dx)} dy ${Math.round(g.dy)} · v ${Math.hypot(g.vx, g.vy).toFixed(2)}`;
    }
    setAimed({ direction: c.direction, armed: c.armed });
  };

  const settle = (transition: string) => {
    if (card.current) {
      card.current.style.transition = transition;
      card.current.style.transform = "";
    }
    if (next.current) {
      next.current.style.transition = transition;
      next.current.style.transform = "";
    }
    if (stamp.current) stamp.current.style.opacity = "0";
    setAimed({ direction: null, armed: false });
  };

  const fling = (direction: Direction, how: string) => {
    const article = stack.current;
    if (!article || busy.current) return;
    if (direction === "up") {
      openSource(article);
      stack.commit("up", how);
      settle("transform 200ms ease-out");
      return;
    }
    busy.current = true;
    setAimed({ direction, armed: true });
    if (stamp.current) stamp.current.style.opacity = "1";
    const g = gesture.current;
    const dy = g?.dy ?? 0;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (card.current) {
      card.current.style.transition = "transform 220ms ease-in";
      card.current.style.transform =
        direction === "left"
          ? `translate3d(${-w * 1.2}px, ${dy}px, 0) rotate(-25deg)`
          : direction === "right"
            ? `translate3d(${w * 1.2}px, ${dy}px, 0) rotate(25deg)`
            : `translate3d(${g?.dx ?? 0}px, ${h * 1.2}px, 0)`;
    }
    if (next.current) {
      next.current.style.transition = "transform 220ms ease-out";
      next.current.style.transform = "translate3d(0, 0, 0) scale(1)";
    }
    gesture.current = null;
    setTimeout(() => {
      busy.current = false;
      aimed.current = { direction: null, armed: false };
      setAim(aimed.current);
      stack.commit(direction, how);
    }, 220);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || busy.current || !card.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = card.current.getBoundingClientRect();
    const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    gesture.current = {
      ...sample,
      samples: [sample],
      width: box.width,
      height: box.height,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
    };
    card.current.style.transition = "none";
    if (next.current) next.current.style.transition = "none";
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    g.samples = [...g.samples.slice(-10), sample];
    const first = g.samples.find((s) => sample.t - s.t <= 80) ?? g.samples[0];
    const dt = Math.max(1, sample.t - first.t);
    g.dx = sample.x - g.x;
    g.dy = sample.y - g.y;
    g.vx = (sample.x - first.x) / dt;
    g.vy = (sample.y - first.y) / dt;
    if (frame.current === null) {
      frame.current = requestAnimationFrame(paint);
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    const moved = Math.hypot(event.clientX - g.x, event.clientY - g.y);
    if (moved < 8 && event.timeStamp - g.t < 400) {
      gesture.current = null;
      settle("none");
      stack.note("Tap → would open the text summary");
      return;
    }
    const c = classify(g.dx, g.dy, g.vx, g.vy, g.width, g.height);
    if (c.armed && c.direction) {
      fling(c.direction, c.how);
    } else {
      gesture.current = null;
      settle("transform 200ms ease-out");
    }
  };

  const onPointerCancel = () => {
    gesture.current = null;
    settle("transform 200ms ease-out");
  };

  useTriageKeys(
    (direction) => fling(direction, "key"),
    () => stack.note("s → would open the text summary"),
  );

  const current = stack.current;
  const upcoming = stack.upcoming[0];
  const act: Act = {
    triage: (direction) => fling(direction, "button"),
    summary: () => stack.note("Summarize → would open the text summary"),
  };
  const footerFor = (article: StackArticle) =>
    controls === "footer" ? (
      <ListFooterActions act={act} readingTime={article.readingTime} />
    ) : controls === "below" ? (
      false
    ) : undefined;

  const cardBlock = current && (
    <div className="relative h-fit max-h-full w-full max-w-4xl">
      {upcoming && (
        <div
          key={upcoming.id}
          ref={next}
          inert
          className="absolute inset-0 overflow-hidden rounded-xl will-change-transform"
          style={{ transform: "translate3d(0, 10px, 0) scale(0.96)" }}
        >
          <ListCard article={upcoming} footer={footerFor(upcoming)} />
        </div>
      )}

      <div
        key={current.id}
        ref={card}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        className={cn(
          "relative flex cursor-grab touch-none flex-col will-change-transform select-none active:cursor-grabbing",
          controls === "footer"
            ? "max-h-[calc(100dvh-11rem)]"
            : "max-h-[calc(100dvh-18rem)]",
        )}
      >
        <ListCard article={current} footer={footerFor(current)} />

        <div
          ref={stamp}
          className={cn(
            "bg-card pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border-2 px-3 py-1 text-lg font-bold tracking-wide uppercase",
            aim.armed
              ? "border-primary text-primary"
              : "border-muted-foreground text-muted-foreground",
          )}
          style={{ opacity: 0 }}
        >
          {aim.direction &&
            (() => {
              const { Icon, label } = ACTIONS[aim.direction];
              return (
                <>
                  <Icon className="size-5" />
                  {label}
                </>
              );
            })()}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden pt-3">
      <details className="bg-muted text-muted-foreground mx-3 rounded-md border px-3 py-1 font-mono text-xs">
        <summary className="cursor-pointer">
          <span ref={readout}>dx 0 dy 0 · v 0.00</span> ·{" "}
          {aim.direction ? ACTIONS[aim.direction].label : "—"}
          {aim.armed ? " · ARMED" : ""}
        </summary>
        <p className="py-1">{RULE}</p>
        <ul>
          {stack.log.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        <button className="my-1 underline" onClick={stack.reset}>
          Reset stack
        </button>
      </details>

      {current ? (
        <div className="flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto px-4 pb-16">
          {cardBlock}
          <Controls
            kind={controls}
            act={act}
            readingTime={current.readingTime}
          />
        </div>
      ) : (
        <AllCaughtUp onReset={stack.reset} />
      )}
    </div>
  );
};

export default VariantThrowCard;
