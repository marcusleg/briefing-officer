import { VoiceDisc } from "@/components/chat/voice-disc";
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Animation frames, run by hand. */
let frames: FrameRequestCallback[] = [];
const runFrame = () => {
  const due = frames;
  frames = [];
  for (const frame of due) frame(performance.now());
};

const reducedMotion = (matches: boolean) =>
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches })),
  );

beforeEach(() => {
  frames = [];
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((frame: FrameRequestCallback) => frames.push(frame)),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  reducedMotion(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const disc = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("[data-state]")!;

describe("VoiceDisc", () => {
  it.each([
    ["listening", "lucide-mic", "bg-accent-cyan"],
    ["thinking", "lucide-brain", "brand-mark"],
    ["speaking", "lucide-sparkles", "brand-mark"],
  ] as const)("shows %s with its icon and color", (state, icon, color) => {
    const { container } = render(<VoiceDisc state={state} />);

    expect(disc(container).querySelector(`svg.${icon}`)).not.toBeNull();
    expect(disc(container)).toHaveClass(color);
  });

  it("is gray and pulses while thinking, without following any voice", () => {
    const { container } = render(
      <VoiceDisc state="thinking" loudness={() => 1} />,
    );

    expect(disc(container)).toHaveClass(
      "grayscale",
      "motion-safe:animate-voice-think",
    );
    expect(frames).toHaveLength(0);
  });

  it("grows with the voice it is given, at most by 8%", () => {
    const { container } = render(
      <VoiceDisc state="speaking" loudness={() => 1} />,
    );

    for (let i = 0; i < 60; i++) runFrame();

    expect(Number(disc(container).style.scale)).toBeCloseTo(1.08, 3);
    expect(disc(container)).not.toHaveClass(
      "motion-safe:animate-voice-breathe",
    );
  });

  it("breathes while a voice it cannot hear speaks", () => {
    const { container } = render(<VoiceDisc state="speaking" />);

    expect(disc(container)).toHaveClass("motion-safe:animate-voice-breathe");
    expect(frames).toHaveLength(0);
  });

  it("stays still for readers who ask for less motion", () => {
    reducedMotion(true);
    const { container } = render(
      <VoiceDisc state="listening" loudness={() => 1} />,
    );

    expect(frames).toHaveLength(0);
    expect(disc(container).style.scale).toBe("");
  });
});
