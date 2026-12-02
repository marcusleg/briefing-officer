import { loudnessOf, PlaybackMeter } from "@/lib/loudness";
import { describe, expect, it, vi } from "vitest";

const tone = (amplitude: number) =>
  Float32Array.from({ length: 512 }, (_, i) => amplitude * Math.sin(i / 4));

describe("loudnessOf", () => {
  it("is 0 for silence and for no samples", () => {
    expect(loudnessOf(new Float32Array(512))).toBe(0);
    expect(loudnessOf(new Float32Array(0))).toBe(0);
  });

  it("is 1 for loud speech and in between for quieter speech", () => {
    expect(loudnessOf(tone(0.9))).toBe(1);
    const quiet = loudnessOf(tone(0.02));
    expect(quiet).toBeGreaterThan(0);
    expect(quiet).toBeLessThan(loudnessOf(tone(0.1)));
  });
});

const fakeContext = () => {
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const analyser = {
    ...node(),
    fftSize: 0,
    getFloatTimeDomainData: vi.fn((samples: Float32Array) => samples.fill(0.5)),
  };
  const sources: ReturnType<typeof node>[] = [];
  const context = {
    destination: {},
    createAnalyser: () => analyser,
    createMediaElementSource: vi.fn(() => {
      const source = node();
      sources.push(source);
      return source;
    }),
  };
  return { context: context as unknown as AudioContext, analyser, sources };
};

describe("PlaybackMeter", () => {
  it("measures the latest element, routing each through the context once", () => {
    const { context, analyser, sources } = fakeContext();
    const meter = new PlaybackMeter(context);
    const first = {} as HTMLMediaElement;
    const second = {} as HTMLMediaElement;

    expect(meter.measure(first)).toBe(true);
    expect(meter.measure(first)).toBe(true);
    expect(sources).toHaveLength(1);
    expect(sources[0].connect).toHaveBeenCalledExactlyOnceWith(analyser);

    meter.measure(second);
    expect(sources).toHaveLength(2);
    expect(sources[0].disconnect).toHaveBeenCalled();
    expect(sources[1].connect).toHaveBeenCalledWith(analyser);

    expect(meter.read()).toBe(1);
  });

  it("leaves an element it cannot route unmeasured", () => {
    const { context } = fakeContext();
    vi.mocked(context.createMediaElementSource).mockImplementation(() => {
      throw new DOMException("already connected", "InvalidStateError");
    });
    const meter = new PlaybackMeter(context);

    expect(meter.measure({} as HTMLMediaElement)).toBe(false);
  });
});
