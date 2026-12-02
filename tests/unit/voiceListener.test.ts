import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The detector's options, so a test can say when speech ended.
const detector = vi.hoisted(() => ({
  options: undefined as
    { onSpeechEnd: (audio: Float32Array) => void } | undefined,
}));

vi.mock("@ricky0123/vad-web", () => ({
  MicVAD: {
    new: async (options: typeof detector.options) => {
      detector.options = options;
      return {
        start: async () => {},
        pause: async () => {},
        destroy: async () => {},
      };
    },
  },
  utils: { encodeWAV: () => new ArrayBuffer(44) },
}));

import { VoiceListener, type VoiceListenerEvents } from "@/lib/voice-listener";

/** An audio context whose tone ends as soon as it is stopped. */
const audioContext = () => {
  const param = {
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
  };
  const gain = { gain: param, connect: () => {} };
  return {
    currentTime: 0,
    destination: {},
    resume: async () => {},
    createGain: () => gain,
    createOscillator: () => {
      const oscillator = {
        type: "",
        frequency: param,
        onended: undefined as (() => void) | undefined,
        connect: () => gain,
        start: () => {},
        stop: () => oscillator.onended?.(),
      };
      return oscillator;
    },
  } as unknown as AudioContext;
};

let transcription: { text: string; language: string | null };
let languageResponse: (signal: AbortSignal) => Promise<Response>;
const fetchMock = vi.fn(async (url: string, init: RequestInit) =>
  url === "/api/transcription"
    ? Response.json(transcription)
    : languageResponse(init.signal!),
);

const languageRequests = () =>
  fetchMock.mock.calls.filter(([url]) => url === "/api/spoken-language");

const events = () =>
  ({
    onTranscribing: vi.fn(),
    onQuestion: vi.fn(),
    onLanguage: vi.fn(),
    onNothingHeard: vi.fn(),
    onSilence: vi.fn(),
    onFailure: vi.fn(),
  }) satisfies VoiceListenerEvents;

let listener: VoiceListener | undefined;

/** Starts listening and has the reader ask a question. */
const ask = async (handlers: VoiceListenerEvents) => {
  listener = new VoiceListener(audioContext(), handlers);
  await listener.listen();
  detector.options!.onSpeechEnd(new Float32Array(16));
  await vi.waitFor(() => expect(handlers.onQuestion).toHaveBeenCalled());
};

beforeEach(() => {
  detector.options = undefined;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  transcription = { text: "Was gibt es Neues?", language: null };
  languageResponse = async () => Response.json({ language: "de" });
});

afterEach(() => {
  listener?.close();
  listener = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("VoiceListener", () => {
  it("asks with the language the transcription reported, requesting none", async () => {
    transcription = { text: "What's new?", language: "en" };
    const handlers = events();

    await ask(handlers);

    expect(handlers.onQuestion).toHaveBeenCalledWith("What's new?", "en");
    expect(languageRequests()).toHaveLength(0);
    expect(handlers.onLanguage).not.toHaveBeenCalled();
  });

  it("asks at once without a reported language, then reports the one determined", async () => {
    const handlers = events();

    await ask(handlers);

    expect(handlers.onQuestion).toHaveBeenCalledWith(
      "Was gibt es Neues?",
      undefined,
    );
    await vi.waitFor(() =>
      expect(handlers.onLanguage).toHaveBeenCalledWith("de"),
    );
    expect(JSON.parse(String(languageRequests()[0][1].body))).toEqual({
      text: "Was gibt es Neues?",
    });
  });

  it.each([
    {
      name: "the request fails",
      respond: async () => new Response("down", { status: 502 }),
    },
    {
      name: "the request cannot be sent",
      respond: async () => Promise.reject(new TypeError("offline")),
    },
    {
      name: "the answer holds no language",
      respond: async () => Response.json({}),
    },
  ])("reports English when $name", async ({ respond }) => {
    languageResponse = respond;
    const handlers = events();

    await ask(handlers);

    await vi.waitFor(() =>
      expect(handlers.onLanguage).toHaveBeenCalledWith("en"),
    );
  });

  it("reports English when the language takes longer than 5 seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    languageResponse = (signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      );
    const handlers = events();
    listener = new VoiceListener(audioContext(), handlers);
    await listener.listen();
    detector.options!.onSpeechEnd(new Float32Array(16));
    // Waits for the request without moving the faked clock, as vi.waitUntil
    // would.
    while (languageRequests().length === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    await vi.advanceTimersByTimeAsync(4999);
    expect(handlers.onLanguage).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(handlers.onLanguage).toHaveBeenCalledWith("en");
  });

  it("reports no language once closed", async () => {
    let answer: (response: Response) => void = () => {};
    languageResponse = () => new Promise((resolve) => (answer = resolve));
    const handlers = events();

    await ask(handlers);
    listener!.close();
    answer(Response.json({ language: "de" }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(handlers.onLanguage).not.toHaveBeenCalled();
  });
});
