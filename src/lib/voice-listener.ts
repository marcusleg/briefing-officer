import { DEFAULT_LANGUAGE } from "@/lib/language";
import { loudnessOf } from "@/lib/loudness";
import type { MicVAD } from "@ricky0123/vad-web";

/** The longest question Voice Mode records and /api/transcription accepts, in seconds. */
export const MAX_RECORDING_SECONDS = 60;

/** Without a word for this long, Voice Mode ends. */
export const SILENCE_TIMEOUT_MS = 30_000;

// The detector hands over 16 kHz mono audio.
const SAMPLE_RATE = 16000;

// The recording starts with the moments before speech was detected, so speech
// is cut off a little before the limit.
const MAX_SPEECH_MS = (MAX_RECORDING_SECONDS - 2) * 1000;

// How long the reader must be quiet before their question counts as finished,
// about 700 ms: the detector rounds it down to whole 32 ms frames. Every
// answer waits this long, so it is kept short, yet longer than a pause
// between words.
const END_OF_SPEECH_MS = 700;

// How long reading the answer aloud waits for its language to be determined
// before reading it in English.
const LANGUAGE_TIMEOUT_MS = 5000;

// Where scripts/copy-vad-assets.mjs puts the model, worklet and WebAssembly.
const ASSET_PATH = "/vad/";

/**
 * The ISO 639-1 code of the language a question was asked in, or undefined
 * while it is still being determined. /api/transcription sends the latter as
 * null.
 */
export type QuestionLanguage = string | undefined;

export type VoiceListenerFailure =
  /** The detector could not load. */
  | "unavailable"
  /** The microphone was denied or is missing. */
  | "microphone"
  /** The recording could not be transcribed. */
  | "transcription";

export interface VoiceListenerEvents {
  /** The reader stopped speaking; the mic is closed while it is transcribed. */
  onTranscribing: () => void;
  /**
   * What the reader asked, and the ISO 639-1 code of the language they asked
   * it in. The language is undefined when the speech-to-text service did not
   * report it; `onLanguage` follows once it is determined. The mic stays
   * closed until `listen()`.
   */
  onQuestion: (text: string, language: QuestionLanguage) => void;
  /** The language of the last question, when `onQuestion` lacked it. */
  onLanguage: (language: string) => void;
  /** The recording held no words; the listener starts a new turn. */
  onNothingHeard: () => void;
  /** The reader said nothing for `SILENCE_TIMEOUT_MS`. */
  onSilence: () => void;
  onFailure: (failure: VoiceListenerFailure) => void;
}

const playTone = (context: AudioContext) =>
  new Promise<void>((resolve) => {
    const start = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(660, start);
    oscillator.frequency.linearRampToValueAtTime(880, start + 0.12);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => resolve();
    oscillator.start(start);
    oscillator.stop(start + 0.2);
    // A suspended context never ends the tone; listening starts regardless.
    setTimeout(resolve, 400);
  });

const transcribe = async (
  audio: Float32Array,
  signal: AbortSignal,
): Promise<{ text: string; language: QuestionLanguage }> => {
  const { utils } = await import("@ricky0123/vad-web");
  const samples = audio.subarray(0, MAX_RECORDING_SECONDS * SAMPLE_RATE);
  const response = await fetch("/api/transcription", {
    method: "POST",
    headers: { "Content-Type": "audio/wav" },
    // 16-bit PCM: half the size of the detector's 32-bit floats.
    body: utils.encodeWAV(samples, 1, SAMPLE_RATE, 1, 16),
    signal,
  });
  if (!response.ok) {
    throw new Error(`Transcription failed with ${response.status}.`);
  }
  const { text, language } = (await response.json()) as {
    text?: unknown;
    language?: unknown;
  };
  return {
    text: typeof text === "string" ? text.trim() : "",
    language: typeof language === "string" ? language : undefined,
  };
};

/**
 * The language `text` is in, or English when the request fails or takes
 * longer than `LANGUAGE_TIMEOUT_MS`. Aborting `signal` stops the request.
 */
const requestSpokenLanguage = async (text: string, signal: AbortSignal) => {
  // AbortSignal.any is newer than some browsers the app supports, so the
  // turn's signal and the timeout are joined by hand.
  const request = new AbortController();
  const stop = () => request.abort();
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, LANGUAGE_TIMEOUT_MS);
  try {
    const response = await fetch("/api/spoken-language", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: request.signal,
    });
    if (!response.ok) return DEFAULT_LANGUAGE;
    const { language } = (await response.json()) as { language?: unknown };
    return typeof language === "string" ? language : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
};

/**
 * Voice Mode's ear: on `listen()` it plays a tone, opens the mic, waits for
 * the reader to finish speaking, closes the mic and transcribes what was said.
 * End of speech is detected in the browser by Silero VAD.
 */
export class VoiceListener {
  #events: VoiceListenerEvents;
  #context: AudioContext;
  #vad: Promise<MicVAD> | undefined;
  #silenceTimer: ReturnType<typeof setTimeout> | undefined;
  #speechTimer: ReturnType<typeof setTimeout> | undefined;
  #request: AbortController | undefined;
  #closed = false;
  // How loud the reader is speaking, while they are.
  #loudness = 0;
  #hearing = false;

  /** `context` plays the tone and hears the mic; the listener never closes it. */
  constructor(context: AudioContext, events: VoiceListenerEvents) {
    this.#context = context;
    this.#events = events;
  }

  /** Starts a listening turn, marked by a tone. */
  async listen() {
    if (this.#closed) return;

    let vad: MicVAD;
    try {
      vad = await this.#loadVad();
    } catch {
      this.#fail("unavailable");
      return;
    }

    await this.#context.resume().catch(() => {});
    await playTone(this.#context);
    if (this.#closed) return;

    try {
      await vad.start();
    } catch {
      this.#fail("microphone");
      return;
    }
    if (this.#closed) {
      // Closed while the mic was opening, when destroying the detector threw.
      void vad.destroy().catch(() => {});
      return;
    }

    this.#waitForSpeech();
  }

  /**
   * How loud the reader is speaking right now, from 0 to 1, and 0 whenever no
   * speech is being heard.
   */
  loudness = () => (this.#hearing ? this.#loudness : 0);

  /** Stops recording and any transcription, and releases the mic. */
  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#clearTimers();
    this.#request?.abort();
    void Promise.resolve(this.#vad)
      .then((vad) => vad?.destroy())
      // Destroying a detector whose mic has not opened yet throws; listen()
      // destroys it once the mic is open.
      .catch(() => {});
  }

  #loadVad() {
    if (!this.#vad) {
      const audioContext = this.#context;
      this.#vad = import("@ricky0123/vad-web").then(({ MicVAD }) =>
        MicVAD.new({
          model: "v5",
          baseAssetPath: ASSET_PATH,
          onnxWASMBasePath: ASSET_PATH,
          audioContext,
          startOnLoad: false,
          redemptionMs: END_OF_SPEECH_MS,
          // Pausing mid-question, at the length limit, hands over what was said.
          submitUserSpeechOnPause: true,
          onFrameProcessed: (_, frame) => {
            this.#loudness = loudnessOf(frame);
          },
          onSpeechStart: () => this.#hearSpeech(),
          onVADMisfire: () => this.#waitForSpeech(),
          onSpeechEnd: (audio) => void this.#finishSpeech(audio),
        }),
      );
    }
    return this.#vad;
  }

  #waitForSpeech() {
    this.#hearing = false;
    this.#clearTimers();
    this.#silenceTimer = setTimeout(() => {
      if (this.#closed) return;
      this.#events.onSilence();
    }, SILENCE_TIMEOUT_MS);
  }

  #hearSpeech() {
    this.#hearing = true;
    this.#clearTimers();
    this.#speechTimer = setTimeout(
      () => void this.#vad?.then((vad) => vad.pause()),
      MAX_SPEECH_MS,
    );
  }

  async #finishSpeech(audio: Float32Array) {
    this.#hearing = false;
    if (this.#closed) return;
    this.#clearTimers();
    const vad = await this.#vad;
    await vad?.pause();
    if (this.#closed) return;

    this.#events.onTranscribing();
    const request = new AbortController();
    this.#request = request;
    let question: { text: string; language: QuestionLanguage };
    try {
      question = await transcribe(audio, request.signal);
    } catch {
      this.#fail("transcription");
      return;
    }
    if (this.#closed) return;

    if (question.text === "") {
      this.#events.onNothingHeard();
      void this.listen();
      return;
    }

    this.#events.onQuestion(question.text, question.language);
    // The answer is already being written while the language is determined;
    // it is only needed once the answer is read aloud.
    if (question.language === undefined) {
      const language = await requestSpokenLanguage(
        question.text,
        request.signal,
      );
      if (!this.#closed) this.#events.onLanguage(language);
    }
  }

  #fail(failure: VoiceListenerFailure) {
    if (this.#closed) return;
    this.#events.onFailure(failure);
  }

  #clearTimers() {
    clearTimeout(this.#silenceTimer);
    clearTimeout(this.#speechTimer);
  }
}
