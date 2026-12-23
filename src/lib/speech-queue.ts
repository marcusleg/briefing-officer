/**
 * What every queue that reads through /api/speech has in common: the interface
 * `useServerSpeech` drives, the state it shows, and the request for one
 * sentence's audio.
 */

/** The state of `SpeechControls`, which describes each field. */
export interface ServerSpeechSnapshot {
  activeIndex: number | undefined;
  buffering: boolean;
  ended: boolean;
  failed: boolean;
  heard: boolean;
}

export const INITIAL_SERVER_SPEECH_SNAPSHOT: ServerSpeechSnapshot = {
  activeIndex: undefined,
  buffering: false,
  ended: false,
  failed: false,
  heard: false,
};

/** What `useServerSpeech` drives, whichever way the clips are played. */
export interface SpeechQueue {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ServerSpeechSnapshot;
  enqueue: (sentence: string) => void;
  /** No more sentences will be enqueued. */
  finish: () => void;
  playFrom: (index: number) => void;
  /** Stops playback and releases every request and clip. Sentences are kept. */
  dispose: () => void;
}

/** Learns of the <audio> element a queue plays through, once it is created. */
export type AudioElementListener = (element: HTMLAudioElement) => void;

/**
 * What the text being read is: about an article, read in the article's
 * language, or text of its own, such as a chat answer, read in `language`.
 */
export type SpeechSubject = { articleId: number } | { language: string };

/** Requests one sentence's audio. Rejects unless the service answered with it. */
export const requestSpeech = async (
  subject: SpeechSubject,
  text: string,
  signal: AbortSignal,
) => {
  const response = await fetch("/api/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...subject, text }),
    signal,
  });
  if (!response.ok) {
    throw new Error(`Speech request failed with ${response.status}`);
  }
  return response;
};
