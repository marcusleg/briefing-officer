"use client";

// PROTOTYPE (#928) variant "card": the article list's own ArticleCard,
// unchanged, inside A2's gesture. Swipes run the same server actions as the
// card's buttons, so both really change the article's status (in the demo
// database). Presses on the card's buttons and links never start a drag.

import {
  dismissArticle,
  markArticleAsNotInteresting,
  markArticleAsReadLater,
} from "@/app/feed/article-actions";
import {
  ACTIONS,
  type Direction,
} from "@/app/feed/card-stack-prototype/shared";
import ArticleCard from "@/components/article/article-card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { CheckCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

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
  return {
    direction: Math.abs(d) > 10 ? direction : null,
    progress: Math.min(1, Math.abs(d) / limit),
    armed:
      Math.abs(d) >= limit ||
      (Math.abs(v) > 0.6 && Math.abs(d) > 30 && Math.sign(v) === Math.sign(d)),
  };
};

interface Gesture {
  x: number;
  y: number;
  samples: { t: number; x: number; y: number }[];
  width: number;
  height: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
}

const VariantRealCard = ({ listed }: { listed: ListedArticle[] }) => {
  const router = useRouter();
  const [gone, setGone] = useState<Set<number>>(new Set());
  const [aim, setAim] = useState<Aim>({ direction: null, armed: false });
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLDivElement>(null);
  const stamp = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const aimed = useRef<Aim>({ direction: null, armed: false });
  const busy = useRef(false);

  const visible = listed.filter(
    (article) => article.status === "UNREAD" && !gone.has(article.id),
  );
  const current = visible[0];
  const upcoming = visible[1];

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
    setAimed({ direction: c.direction, armed: c.armed });
  };

  const settle = () => {
    for (const element of [card.current, next.current]) {
      if (!element) continue;
      element.style.transition = "transform 200ms ease-out";
      element.style.transform = "";
    }
    if (stamp.current) stamp.current.style.opacity = "0";
    setAimed({ direction: null, armed: false });
  };

  const fling = (direction: Direction) => {
    const article = current;
    if (!article || busy.current) return;
    if (direction === "up") {
      window.open(article.link, "_blank", "noopener,noreferrer");
      gesture.current = null;
      settle();
      return;
    }
    busy.current = true;
    const g = gesture.current;
    gesture.current = null;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (card.current) {
      card.current.style.transition = "transform 220ms ease-in";
      card.current.style.transform =
        direction === "left"
          ? `translate3d(${-w * 1.2}px, ${g?.dy ?? 0}px, 0) rotate(-25deg)`
          : direction === "right"
            ? `translate3d(${w * 1.2}px, ${g?.dy ?? 0}px, 0) rotate(25deg)`
            : `translate3d(${g?.dx ?? 0}px, ${h * 1.2}px, 0)`;
    }
    if (next.current) {
      next.current.style.transition = "transform 220ms ease-out";
      next.current.style.transform = "translate3d(0, 0, 0) scale(1)";
    }
    setTimeout(async () => {
      busy.current = false;
      aimed.current = { direction: null, armed: false };
      setAim(aimed.current);
      setGone((previous) => new Set(previous).add(article.id));
      if (direction === "left") await dismissArticle(article.id);
      if (direction === "right") await markArticleAsReadLater(article.id);
      if (direction === "down") {
        await markArticleAsNotInteresting(article.id);
        router.refresh();
      }
    }, 220);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (
      event.button !== 0 ||
      busy.current ||
      !card.current ||
      target.closest("button, a, input, [role='button']")
    ) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = card.current.getBoundingClientRect();
    const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    gesture.current = {
      x: sample.x,
      y: sample.y,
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
    if (frame.current === null) frame.current = requestAnimationFrame(paint);
  };

  const onPointerUp = () => {
    const g = gesture.current;
    if (!g) return;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    const c = classify(g.dx, g.dy, g.vx, g.vy, g.width, g.height);
    if (c.armed && c.direction) {
      fling(c.direction);
    } else {
      gesture.current = null;
      settle();
    }
  };

  const onPointerCancel = () => {
    gesture.current = null;
    settle();
  };

  if (!current) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CheckCircle />
          </EmptyMedia>
          <EmptyTitle>All caught up!</EmptyTitle>
          <EmptyDescription>
            You&apos;ve gone through all your unread articles.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="relative">
        {upcoming && (
          <div
            key={upcoming.id}
            ref={next}
            inert
            className="absolute inset-0 overflow-hidden rounded-xl will-change-transform"
            style={{ transform: "translate3d(0, 10px, 0) scale(0.96)" }}
          >
            <ArticleCard article={upcoming} className="h-full" />
          </div>
        )}

        <div
          key={current.id}
          ref={card}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          className="relative touch-none will-change-transform select-none"
        >
          <ArticleCard article={current} />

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
    </div>
  );
};

export default VariantRealCard;
