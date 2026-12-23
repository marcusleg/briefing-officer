import type { SpeechControls } from "@/hooks/speech-controls";
import { useServerSpeech } from "@/hooks/use-server-speech";
import { useSpeechSynthesis } from "@/hooks/use-speech-synthesis";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FakeAudio,
  type FakeSpeechRequest,
  installServerSpeech,
} from "../../helpers/server-speech";
import { installSpeechEngine } from "../../helpers/speech-synthesis";
import {
  FakeStreamAudio,
  installStreamSpeech,
} from "../../helpers/stream-speech";

afterEach(() => vi.unstubAllGlobals());

/** What the browser and the speech service do while an engine reads. */
interface Surroundings {
  useSpeech: () => SpeechControls;
  /** The sentence playback has reached starts to be heard. */
  start: () => Promise<void>;
  /** The sentence being heard plays to its end. */
  hearOut: () => Promise<void>;
  /** The browser blocks playback instead of starting it. */
  block: () => Promise<void>;
  /** A headset button pauses playback, or plays it again. */
  pauseOutside: () => void;
  playOutside: () => Promise<void>;
}

/** Lets fetches, appends and media events run to completion. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  });

const respondToAll = async (requests: FakeSpeechRequest[]) => {
  for (const request of requests) if (!request.settled) request.respond();
  await settle();
};

const browserVoices = (): Surroundings => {
  const engine = installSpeechEngine();
  let reached = 0;
  return {
    useSpeech: () => useSpeechSynthesis("en"),
    start: async () => act(() => engine.spoken()[reached].onstart!()),
    hearOut: async () => {
      act(() => engine.spoken()[reached].onend!());
      reached += 1;
    },
    block: async () =>
      act(() => {
        for (const utterance of engine.spoken()) {
          utterance.onerror!({ error: "not-allowed" });
        }
      }),
    // The engine tells the page nothing about either.
    pauseOutside: () => engine.pause(),
    playOutside: async () => engine.resume(),
  };
};

const clipQueue = (): Surroundings => {
  const speech = installServerSpeech();
  return {
    useSpeech: () => useServerSpeech({ language: "en" }),
    start: () => respondToAll(speech.requests),
    hearOut: async () => {
      act(() => speech.audio().finish());
      await settle();
    },
    block: async () => {
      FakeAudio.rejectNextPlay = "NotAllowedError";
      await respondToAll(speech.requests);
    },
    pauseOutside: () => act(() => speech.audio().pause()),
    playOutside: () => act(() => speech.audio().play()),
  };
};

const streamQueue = (): Surroundings => {
  const speech = installStreamSpeech();
  let heard = 0;
  return {
    useSpeech: () => useServerSpeech({ language: "en" }),
    start: () => respondToAll(speech.requests),
    hearOut: async () => {
      heard += 1;
      act(() => {
        // Every sentence lasts a second on the fake timeline.
        if (heard < speech.source().end) speech.audio().advanceTo(heard);
        else speech.audio().playToEnd();
      });
      await settle();
    },
    block: async () => {
      FakeStreamAudio.rejectNextPlay = "NotAllowedError";
      await respondToAll(speech.requests);
    },
    pauseOutside: () => act(() => speech.audio().pause()),
    playOutside: () => act(() => speech.audio().play()),
  };
};

describe.each([
  { engine: "the browser's voices", surround: browserVoices },
  { engine: "the clip queue", surround: clipQueue },
  { engine: "the stream queue", surround: streamQueue },
])("SpeechControls of $engine", ({ surround }) => {
  const read = async (sentences: string[]) => {
    const surroundings = surround();
    const { result } = renderHook(surroundings.useSpeech);
    act(() => {
      sentences.forEach(result.current.enqueue);
      result.current.playFrom(0);
    });
    await settle();
    return { ...surroundings, controls: () => result.current };
  };
  const READING = { ended: false, failed: false };
  const ENDED = { ended: true, failed: false };
  const FAILED = { ended: false, failed: true };

  it("ends after the last sentence", async () => {
    const { controls, start, hearOut } = await read(["One.", "Two."]);
    act(() => controls().finish());
    expect(controls()).toMatchObject({ ...READING, heard: false });

    await start();
    expect(controls()).toMatchObject({ ...READING, heard: true });
    await hearOut();
    expect(controls()).toMatchObject(READING);

    await start();
    expect(controls().activeIndex).toBe(1);
    await hearOut();
    expect(controls()).toMatchObject({ ...ENDED, heard: true });
    expect(controls().activeIndex).toBeUndefined();
  });

  it("does not end while more sentences may come, and resumes for a late one", async () => {
    const { controls, start, hearOut } = await read(["One."]);
    await start();
    await hearOut();
    expect(controls()).toMatchObject({ ...READING, heard: true });

    act(() => {
      controls().enqueue("Two.");
      controls().finish();
    });
    expect(controls()).toMatchObject(READING);

    await start();
    expect(controls()).toMatchObject({ ...READING, activeIndex: 1 });
    await hearOut();
    expect(controls()).toMatchObject(ENDED);
  });

  it("ends when there is nothing to read", async () => {
    const { controls } = await read([]);
    expect(controls()).toMatchObject(READING);

    act(() => controls().finish());

    expect(controls()).toMatchObject({ ...ENDED, heard: false });
  });

  it("fails when the browser blocks playback before it could start", async () => {
    const { controls, block } = await read(["One.", "Two."]);
    act(() => controls().finish());

    await block();

    expect(controls()).toMatchObject({ ...FAILED, heard: false });
  });

  it("reads again from playFrom() after a failure", async () => {
    const { controls, block, start } = await read(["One."]);
    await block();

    act(() => controls().playFrom(0));
    await settle();
    expect(controls()).toMatchObject(READING);

    await start();
    expect(controls()).toMatchObject({ ...READING, activeIndex: 0 });
  });

  it("neither ends nor fails on a pause from outside the page", async () => {
    const { controls, start, hearOut, pauseOutside, playOutside } = await read([
      "One.",
    ]);
    act(() => controls().finish());
    await start();

    pauseOutside();
    await settle();
    expect(controls()).toMatchObject(READING);

    await playOutside();
    expect(controls()).toMatchObject(READING);
    await hearOut();
    expect(controls()).toMatchObject(ENDED);
  });
});
