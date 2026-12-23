/**
 * What a reader of text aloud needs from a speech engine. Implemented by
 * `useSpeechSynthesis` (the browser's voices) and `useServerSpeech` (a TTS
 * service behind /api/speech), so the reader is indifferent to which one speaks.
 *
 * Sentences are enqueued in order, before or after `playFrom()` starts
 * playback, and `finish()` follows the last one. Playback that has caught up
 * with the sentences waits for the next, or has ended after `finish()`.
 */
export interface SpeechControls {
  /** Playback index of the sentence being heard, once audio has started. */
  activeIndex: number | undefined;
  /** Waiting for the current sentence's audio to arrive. */
  buffering: boolean;
  /**
   * Every sentence has been heard and, after `finish()`, no more will come.
   * The browser's voices skip a sentence they cannot speak, which counts as
   * heard here.
   */
  ended: boolean;
  enqueue: (sentence: string) => void;
  /**
   * Playback stopped because the text cannot be read: the browser blocked it
   * before anything was heard or, with the server voice, the audio of a
   * sentence could not be loaded or decoded. Only `playFrom()` tries again.
   * Never true together with `ended`. A pause from outside the page, such as by
   * a headset button, is neither.
   */
  failed: boolean;
  /** No more sentences will be enqueued. Calling it again changes nothing. */
  finish: () => void;
  /** Something has been heard since `playFrom()`. */
  heard: boolean;
  playFrom: (index: number) => void;
  supported: boolean;
  voiceAvailable: boolean;
}
