import type { SpeechControls } from "@/hooks/speech-controls";
import { DEFAULT_LANGUAGE } from "@/lib/language";
import * as React from "react";

// `speechSynthesis` is a single global shared by every instance of this hook,
// so exactly one of them may own it at a time. Module scope rather than a ref
// because the point is coordination *between* instances during the overlap a
// client-side navigation creates.
let engineOwner: symbol | undefined;

type Playback = "idle" | "playing" | "ranDry";

// Centralizes the "does this environment even have the API" check so no
// caller can forget it: the reader's mount effect calls playFrom(0)
// unconditionally, before the `supported` flag can gate anything.
const speechEngine = () =>
  typeof window !== "undefined" && "speechSynthesis" in window
    ? window.speechSynthesis
    : undefined;

// Engines disagree on the separator. Browsers report the BCP-47 form
// ("de-DE"), while some Linux speech backends surface a POSIX locale
// ("de_DE") instead.
const findVoice = (language: string) =>
  speechEngine()
    ?.getVoices()
    .find(
      (candidate) =>
        candidate.lang?.toLowerCase().split(/[-_]/)[0] === language,
    );

/** Whether the browser has a voice that speaks `language`. */
export const hasVoiceFor = (language: string) =>
  findVoice(language) !== undefined;

/**
 * Drives the Web Speech API as a queue of sentences.
 *
 * Utterances are handed to `speechSynthesis` one sentence at a time and the
 * engine plays them back to back, so text can start speaking while the rest of
 * it is still arriving. Short utterances also stay well under the
 * roughly 15 second cut-off Chrome applies to a single long one.
 *
 * Only one audio surface is mounted at a time, but a client-side navigation
 * briefly overlaps two, so the module-level owner token above arbitrates.
 */
export function useSpeechSynthesis(language: string | null): SpeechControls {
  const [supported, setSupported] = React.useState(false);
  const [voiceAvailable, setVoiceAvailable] = React.useState(false);
  const [ended, setEnded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [heard, setHeard] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState<number | undefined>(
    undefined,
  );

  // Every sentence handed to enqueue(), retained so playFrom() can re-speak
  // from an arbitrary point.
  const sentences = React.useRef<string[]>([]);

  // "ranDry" means playback has no retained sentence left to speak. Lets
  // enqueue() tell "the stream stalled, resume for the new arrival" apart from
  // "playback was never started".
  const playback = React.useRef<Playback>("idle");
  // Set once the whole text has been enqueued.
  const finished = React.useRef(false);
  const setPlayback = React.useCallback((next: Playback) => {
    playback.current = next;
    setEnded(finished.current && next === "ranDry");
  }, []);

  const finish = React.useCallback(() => {
    finished.current = true;
    setPlayback(playback.current);
  }, [setPlayback]);

  // Identifies this instance for the engine-ownership check below. Stable for
  // the lifetime of the instance, so it survives Strict Mode's remount.
  const [ownerToken] = React.useState(() => Symbol("speech-engine-owner"));

  // Resolved once here so every utterance and the voice lookup agree on it.
  const spokenLanguage = language ?? DEFAULT_LANGUAGE;

  // Read at speak() time rather than through state, because sentences are
  // handed to the engine as they stream in, outside a render.
  const voice = React.useRef<SpeechSynthesisVoice | undefined>(undefined);

  // Incremented whenever the engine queue is discarded. cancel() makes the
  // engine fire onend for every pending utterance, so handlers compare against
  // this to tell "my queue finished" from "my queue was thrown away".
  const generation = React.useRef(0);

  React.useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }

    // getVoices() is populated asynchronously in Chrome, so an empty list only
    // means "no voices" after voiceschanged has fired. Linux without
    // speech-dispatcher installed never reports any.
    const syncVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      setSupported(voices.length > 0);

      const match = findVoice(spokenLanguage);
      voice.current = match;
      setVoiceAvailable(match !== undefined);
    };

    syncVoices();
    window.speechSynthesis.addEventListener("voiceschanged", syncVoices);

    return () =>
      window.speechSynthesis?.removeEventListener("voiceschanged", syncVoices);
  }, [spokenLanguage]);

  const speakSentence = React.useCallback(
    (index: number, forGeneration: number) => {
      const engine = speechEngine();
      if (!engine) return;

      const utterance = new SpeechSynthesisUtterance(sentences.current[index]);
      utterance.lang = spokenLanguage;

      // A caller can queue utterances before this hook's effects have run, so
      // the voice may not have been synced yet. Assigned only when a match
      // exists: handing the engine an undefined voice is not the same as
      // leaving it to pick its own default.
      const speakingVoice = voice.current ?? findVoice(spokenLanguage);
      if (speakingVoice) {
        utterance.voice = speakingVoice;
      }

      utterance.onstart = () => {
        if (generation.current !== forGeneration) return;
        setActiveIndex(index);
        setHeard(true);
      };

      const handleDone = () => {
        if (generation.current !== forGeneration) return;

        // More sentences may have arrived while this one was speaking, and the
        // engine is already playing them. Only the true tail ends playback.
        if (index !== sentences.current.length - 1) return;

        setPlayback("ranDry");
        setActiveIndex(undefined);
      };

      utterance.onend = handleDone;
      utterance.onerror = (event) => {
        // The browser blocks speech until the reader interacts with the page.
        // It rejects every sentence handed over with this one too, and their
        // errors no longer count.
        if (
          event.error === "not-allowed" &&
          generation.current === forGeneration
        ) {
          generation.current += 1;
          setPlayback("idle");
          setActiveIndex(undefined);
          setFailed(true);
          return;
        }
        // Any other error costs only this sentence: the engine goes on with
        // the next.
        handleDone();
      };

      engine.speak(utterance);
    },
    [spokenLanguage, setPlayback],
  );

  const playFrom = React.useCallback(
    (index: number) => {
      const engine = speechEngine();
      if (!engine) return;

      generation.current += 1;
      const forGeneration = generation.current;
      engine.cancel();
      // cancel() empties the queue but does not clear a paused flag left on
      // the engine, so a speak() right after would sit silent until
      // something called resume().
      engine.resume();

      setPlayback(index < sentences.current.length ? "playing" : "ranDry");
      setFailed(false);
      // Set once the engine confirms the sentence has started, in onstart.
      setActiveIndex(undefined);
      setHeard(false);

      for (
        let position = index;
        position < sentences.current.length;
        position++
      ) {
        speakSentence(position, forGeneration);
      }
    },
    [speakSentence, setPlayback],
  );

  const enqueue = React.useCallback(
    (sentence: string) => {
      const index = sentences.current.length;
      sentences.current = [...sentences.current, sentence];

      // While playing, hand the sentence straight to the engine — it appends to
      // its own FIFO queue, so playback continues rather than restarting.
      if (playback.current === "playing") {
        speakSentence(index, generation.current);
        return;
      }

      // Playback previously stopped only because it ran out of retained
      // sentences. The stream has caught up, so resume for the sentence that
      // just arrived.
      if (playback.current === "ranDry") {
        setPlayback("playing");
        speakSentence(index, generation.current);
      }
    },
    [speakSentence, setPlayback],
  );

  // Stop playback when the page goes away — but only while this instance is
  // still the engine's owner.
  //
  // Router navigations commit inside a transition, so the outgoing page's
  // cleanup can run *after* the incoming page has mounted and queued its
  // first utterance. Cancelling unconditionally then silences the new page's
  // opening line while everything it streams later survives, because those
  // arrive well after the stale cleanup. Claiming ownership on mount and
  // checking it on cleanup fixes the ordering rather than racing it.
  React.useEffect(() => {
    engineOwner = ownerToken;

    return () => {
      if (engineOwner !== ownerToken) return;
      engineOwner = undefined;
      window.speechSynthesis?.cancel();
    };
  }, [ownerToken]);

  return {
    activeIndex,
    // The browser engine has no network round trip to wait on.
    buffering: false,
    ended,
    enqueue,
    failed,
    finish,
    heard,
    playFrom,
    supported,
    voiceAvailable,
  };
}
