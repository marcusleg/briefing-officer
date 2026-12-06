"use client";

// PROTOTYPE (#928): pieces the three Card Stack variants share. Triage is
// in memory only.

import IntlRelativeTime from "@/components/intl-relative-time";
import FeedIcon from "@/components/navigation/feed-icon";
import { cn } from "@/lib/utils";
import {
  BookmarkIcon,
  ExternalLinkIcon,
  ThumbsDownIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export interface StackArticle {
  id: number;
  title: string;
  link: string;
  feedId: number;
  feedTitle: string;
  hasIcon: boolean;
  iconCheckedAt: number | null;
  publishedAt: number;
  lead: string | null;
  readingTime: string | null;
}

export type Direction = "left" | "right" | "up" | "down";

export const ACTIONS: Record<
  Direction,
  { label: string; key: string; Icon: typeof XIcon }
> = {
  left: { label: "Dismiss", key: "m", Icon: XIcon },
  right: { label: "Read Later", key: "l", Icon: BookmarkIcon },
  up: { label: "Open source", key: "v", Icon: ExternalLinkIcon },
  down: { label: "Not Interested", key: "x", Icon: ThumbsDownIcon },
};

const KEY_TO_DIRECTION: Record<string, Direction> = {
  m: "left",
  l: "right",
  v: "up",
  x: "down",
};

/** The stack itself: which card is on top and what happened so far. */
export const useStack = (articles: StackArticle[]) => {
  const [index, setIndex] = useState(0);
  const [log, setLog] = useState<string[]>([]);

  const note = useCallback(
    (line: string) => setLog((previous) => [line, ...previous].slice(0, 6)),
    [],
  );

  /**
   * Applies a triage to the top card. Opening the source keeps the card on
   * top; everything else moves on to the next one.
   */
  const commit = useCallback(
    (direction: Direction, how: string) => {
      const article = articles[index];
      if (!article) return;
      note(
        `${ACTIONS[direction].label} (${how}): ${article.title.slice(0, 40)}`,
      );
      if (direction === "up") return;
      setIndex((previous) => previous + 1);
    },
    [articles, index, note],
  );

  return {
    current: articles[index] as StackArticle | undefined,
    upcoming: articles.slice(index + 1, index + 3),
    commit,
    note,
    log,
    reset: () => {
      setIndex(0);
      setLog([]);
    },
  };
};

/**
 * Opens the source right away, inside the user gesture, so the browser lets
 * the new tab through.
 */
export const openSource = (article: StackArticle) => {
  window.open(article.link, "_blank", "noopener,noreferrer");
};

/** The stack area's size, kept in state so render can use it. */
export const useAreaSize = () => {
  const [size, setSize] = useState({ width: 360, height: 600 });
  const [node, setNode] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return { measure: setNode, ...size };
};

/** Keys from the article list: m, l, v, x and s. */
export const useTriageKeys = (
  onDirection: (direction: Direction) => void,
  onSummary: () => void,
) => {
  const handlers = useRef({ onDirection, onSummary });
  useEffect(() => {
    handlers.current = { onDirection, onSummary };
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, [contenteditable]") ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const direction = KEY_TO_DIRECTION[event.key];
      if (direction) handlers.current.onDirection(direction);
      if (event.key === "s") handlers.current.onSummary();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
};

/** A key hint, shown only on desktop-sized screens. */
export const KeyHint = ({ children }: { children: string }) => (
  <kbd className="bg-muted text-muted-foreground pointer-events-none hidden h-5 min-w-5 items-center justify-center rounded-sm border px-1 font-mono text-xs md:inline-flex">
    {children}
  </kbd>
);

interface Sample {
  t: number;
  x: number;
  y: number;
}

export interface DragState {
  dx: number;
  dy: number;
  /** px/ms over the last ~80 ms, signed per axis. */
  vx: number;
  vy: number;
  dragging: boolean;
}

const IDLE: DragState = { dx: 0, dy: 0, vx: 0, vy: 0, dragging: false };

/**
 * Pointer tracking every variant builds on. It reports offsets and velocity;
 * each variant decides what they mean. A release that barely moved counts as
 * a tap.
 */
export const useDrag = ({
  onRelease,
  onTap,
  lockAfter,
}: {
  onRelease: (state: DragState) => void;
  onTap: () => void;
  /** Locks the drag to one axis once it has moved this far, in px. */
  lockAfter?: number;
}) => {
  const [state, setState] = useState<DragState>(IDLE);
  const start = useRef<Sample | null>(null);
  const samples = useRef<Sample[]>([]);
  const axis = useRef<"x" | "y" | null>(null);

  const velocity = () => {
    const list = samples.current;
    const last = list[list.length - 1];
    const first = list.find((sample) => last.t - sample.t <= 80) ?? last;
    const dt = Math.max(1, last.t - first.t);
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
  };

  /** Applies the axis lock, when the variant asked for one. */
  const project = (s: Omit<DragState, "dragging">) => {
    if (lockAfter === undefined) return s;
    if (!axis.current && Math.hypot(s.dx, s.dy) > lockAfter) {
      axis.current = Math.abs(s.dx) >= Math.abs(s.dy) ? "x" : "y";
    }
    if (axis.current === "x") return { ...s, dy: 0, vy: 0 };
    if (axis.current === "y") return { ...s, dx: 0, vx: 0 };
    return { dx: 0, dy: 0, vx: 0, vy: 0 };
  };

  const bind = {
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button !== 0) return;
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
      start.current = sample;
      samples.current = [sample];
      axis.current = null;
      setState({ ...IDLE, dragging: true });
    },
    onPointerMove: (event: React.PointerEvent) => {
      if (!start.current) return;
      const sample = { t: event.timeStamp, x: event.clientX, y: event.clientY };
      samples.current = [...samples.current.slice(-10), sample];
      setState({
        ...project({
          dx: sample.x - start.current.x,
          dy: sample.y - start.current.y,
          ...velocity(),
        }),
        dragging: true,
      });
    },
    onPointerUp: (event: React.PointerEvent) => {
      if (!start.current) return;
      const dx = event.clientX - start.current.x;
      const dy = event.clientY - start.current.y;
      const duration = event.timeStamp - start.current.t;
      const released = {
        ...project({ dx, dy, ...velocity() }),
        dragging: false,
      };
      start.current = null;
      if (Math.hypot(dx, dy) < 8 && duration < 400) {
        setState(IDLE);
        onTap();
        return;
      }
      setState(released);
      onRelease(released);
    },
    onPointerCancel: () => {
      start.current = null;
      setState(IDLE);
    },
  };

  return { state, bind, reset: () => setState(IDLE) };
};

/** The card's content: the same in every variant. */
export const CardFace = ({
  article,
  large = false,
}: {
  article: StackArticle;
  large?: boolean;
}) => (
  <div className="flex h-full flex-col gap-3 overflow-hidden">
    <div className="text-muted-foreground flex items-center gap-2 text-sm">
      <FeedIcon
        feedId={article.feedId}
        hasIcon={article.hasIcon}
        iconCheckedAt={
          article.iconCheckedAt ? new Date(article.iconCheckedAt) : null
        }
        paused={false}
      />
      <span className="truncate font-semibold tracking-wide uppercase">
        {article.feedTitle}
      </span>
      <span>·</span>
      <span className="whitespace-nowrap">
        <IntlRelativeTime date={new Date(article.publishedAt)} />
      </span>
    </div>
    <h2
      className={cn(
        "leading-tight font-semibold tracking-tight text-balance",
        large ? "text-3xl" : "text-2xl",
      )}
    >
      {article.title}
    </h2>
    <p
      className={cn(
        "text-prose max-w-content",
        large ? "text-lg leading-relaxed" : "text-base",
      )}
    >
      {article.lead ?? "No lead yet."}
    </p>
    {article.readingTime && (
      <p className="text-muted-foreground mt-auto text-sm">
        {article.readingTime}
      </p>
    )}
  </div>
);

/** The prototype's state readout: what the gesture is doing right now. */
export const StateReadout = ({
  drag,
  aimed,
  armed,
  rule,
  log,
  onReset,
}: {
  drag: DragState;
  aimed: Direction | "diagonal" | null;
  armed: boolean;
  rule: string;
  log: string[];
  onReset: () => void;
}) => (
  <details className="bg-muted text-muted-foreground mx-3 rounded-md border px-3 py-1 font-mono text-xs">
    <summary className="cursor-pointer">
      dx {Math.round(drag.dx)} dy {Math.round(drag.dy)} · v{" "}
      {Math.hypot(drag.vx, drag.vy).toFixed(2)} ·{" "}
      {aimed ? (aimed === "diagonal" ? "diagonal" : ACTIONS[aimed].label) : "—"}
      {armed ? " · ARMED" : ""}
    </summary>
    <p className="py-1">{rule}</p>
    <ul>
      {log.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
    <button className="my-1 underline" onClick={onReset}>
      Reset stack
    </button>
  </details>
);

export const AllCaughtUp = ({ onReset }: { onReset: () => void }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
    <p className="text-2xl font-semibold">All caught up</p>
    <p className="text-muted-foreground">Nothing unread is left.</p>
    <button className="text-primary underline" onClick={onReset}>
      Start over (prototype)
    </button>
  </div>
);
