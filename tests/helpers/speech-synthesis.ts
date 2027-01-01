import { vi } from "vitest";

/**
 * jsdom implements neither `speechSynthesis` nor `SpeechSynthesisUtterance`,
 * so tests that exercise the Web Speech API install these fakes instead.
 */
export class FakeUtterance {
  text: string;
  rate = 1;
  lang = "";
  voice: unknown = undefined;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

/**
 * Installs a fake speech engine and returns it so tests can assert against its
 * calls. Pass an empty array for a browser with no voices installed. Call
 * `vi.unstubAllGlobals()` afterwards.
 *
 * `spoken()` returns the live queue: the utterances handed to `speak()` and not
 * since discarded by `cancel()`. `allSpoken()` returns every utterance ever
 * queued, canceled ones included.
 */
export const installSpeechEngine = (
  voices: unknown[] = [{ name: "Test Voice", lang: "en-US" }],
) => {
  let queue: FakeUtterance[] = [];
  const everQueued: FakeUtterance[] = [];

  const speechSynthesis = {
    speak: vi.fn((utterance: FakeUtterance) => {
      queue.push(utterance);
      everQueued.push(utterance);
    }),
    cancel: vi.fn(() => {
      queue = [];
    }),
    pause: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => voices),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };

  vi.stubGlobal("speechSynthesis", speechSynthesis);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);

  return {
    ...speechSynthesis,
    spoken: () => queue,
    allSpoken: () => everQueued,
  };
};
