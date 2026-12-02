"use client";

import { cn } from "@/lib/utils";
import { BrainIcon, MicIcon, SparklesIcon } from "lucide-react";
import { useEffect, useRef } from "react";

/** Whose turn it is in Voice Mode, as its disc shows it. */
export type VoiceDiscState = "listening" | "thinking" | "speaking";

// On short screens, such as a phone held sideways, the disc shrinks so the
// status and End below it stay in view. Centered, half the disc and the
// ~7.5rem stack of status and End must fit in half the stage, which is the
// viewport less ~4rem of header and padding above it: the disc can take
// 100dvh - 4rem - 2 × 7.5rem = 100dvh - 19rem.
const SIZE =
  "size-[clamp(5rem,100dvh-19rem,15rem)] sm:size-[clamp(5rem,100dvh-19rem,18rem)]";

// At full loudness the disc grows by this share of its size.
const MAX_GROWTH = 0.08;
// Each frame closes this share of the gap to the loudness: quickly as it
// rises, slowly as it falls, so the disc follows syllables without jitter.
const ATTACK = 0.5;
const RELEASE = 0.12;

const ICONS = {
  listening: MicIcon,
  thinking: BrainIcon,
  speaking: SparklesIcon,
};

const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Grows the element with `loudness`, read once a frame, while mounted. */
const useGrowWithLoudness = (
  element: React.RefObject<HTMLDivElement | null>,
  loudness: (() => number) | undefined,
) => {
  useEffect(() => {
    const disc = element.current;
    if (!disc || !loudness || prefersReducedMotion()) return;

    let level = 0;
    let frame = requestAnimationFrame(function grow() {
      const target = loudness();
      level += (target - level) * (target > level ? ATTACK : RELEASE);
      disc.style.scale = String(1 + MAX_GROWTH * level);
      frame = requestAnimationFrame(grow);
    });
    return () => {
      cancelAnimationFrame(frame);
      disc.style.scale = "";
    };
  }, [element, loudness]);
};

interface VoiceDiscProps {
  state: VoiceDiscState;
  /**
   * How loud the voice heard or spoken is right now, from 0 to 1. A speaking
   * disc without it breathes instead.
   */
  loudness?: () => number;
}

/** One turn's disc. A new turn mounts a new one, which fades in. */
const TurnDisc = ({ state, loudness }: VoiceDiscProps) => {
  const disc = useRef<HTMLDivElement>(null);
  useGrowWithLoudness(disc, state === "thinking" ? undefined : loudness);

  const Icon = ICONS[state];

  return (
    // The entrance and the disc's own motion each set `scale`, so they sit on
    // separate elements.
    <div className="animate-in fade-in-0 zoom-in-90 duration-300">
      <div
        ref={disc}
        data-state={state}
        className={cn(
          "grid place-items-center rounded-full",
          SIZE,
          state === "listening"
            ? "bg-accent-cyan text-primary-foreground"
            : "brand-mark transition-[filter] duration-500",
          state === "thinking" && "motion-safe:animate-voice-think grayscale",
          state === "speaking" &&
            !loudness &&
            "motion-safe:animate-voice-breathe",
        )}
      >
        <Icon
          key={state}
          className="animate-in fade-in-0 size-[40%] duration-300"
          strokeWidth={1.5}
        />
      </div>
    </div>
  );
};

/**
 * The large disc at the center of Voice Mode. The reader's turn is a cyan disc
 * with a mic, kept apart from the warm brand colors. The app's turn is the
 * round brand mark: gray while it thinks, in color while it speaks. The disc
 * grows with the voice of the moment.
 */
export const VoiceDisc = ({ state, loudness }: VoiceDiscProps) => (
  <div aria-hidden>
    <TurnDisc
      key={state === "listening" ? "reader" : "app"}
      state={state}
      loudness={loudness}
    />
  </div>
);
