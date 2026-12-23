import type { SpeechControls } from "@/hooks/speech-controls";
import { ServerSpeechQueue } from "@/lib/server-speech-queue";
import {
  type AudioElementListener,
  INITIAL_SERVER_SPEECH_SNAPSHOT,
  type SpeechQueue,
  type SpeechSubject,
} from "@/lib/speech-queue";
import { findStreamFormat, StreamSpeechQueue } from "@/lib/stream-speech-queue";
import * as React from "react";

const getServerSnapshot = () => INITIAL_SERVER_SPEECH_SNAPSHOT;

/**
 * Reads text through the TTS service behind /api/speech: text about an
 * article, or text of its own, such as a chat answer, in the language given.
 *
 * Where Media Source Extensions can play MP3, the clips form one continuous
 * stream, which keeps playing in the background. Elsewhere they play one after
 * another.
 *
 * The queue is bound to the subject it was created for. Each instance owns its
 * own <audio> element, so the overlap a client-side navigation creates needs no
 * coordination between pages. `onAudioElement` learns of that element once it
 * is created, such as to measure what it plays.
 */
export function useServerSpeech(
  subject: SpeechSubject,
  onAudioElement?: AudioElementListener,
): SpeechControls {
  const [queue] = React.useState((): SpeechQueue => {
    const format = findStreamFormat();
    return format
      ? new StreamSpeechQueue(subject, format, onAudioElement)
      : new ServerSpeechQueue(subject, onAudioElement);
  });
  const state = React.useSyncExternalStore(
    queue.subscribe,
    queue.getSnapshot,
    getServerSnapshot,
  );

  // Strict Mode runs this cleanup between its two mount passes. The queue
  // keeps its sentences through dispose(), so the reader's replay works.
  React.useEffect(() => () => queue.dispose(), [queue]);

  return {
    ...state,
    enqueue: queue.enqueue,
    finish: queue.finish,
    playFrom: queue.playFrom,
    supported: true,
    voiceAvailable: true,
  };
}
