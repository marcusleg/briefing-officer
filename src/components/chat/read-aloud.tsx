"use client";

import { MessageAction } from "@/components/ai-elements/message";
import { Spinner } from "@/components/ui/spinner";
import type { SpeechControls } from "@/hooks/speech-controls";
import { useServerSpeech } from "@/hooks/use-server-speech";
import { hasVoiceFor, useSpeechSynthesis } from "@/hooks/use-speech-synthesis";
import { completeSentences, spokenSentences } from "@/lib/chat-speech-text";
import { DEFAULT_LANGUAGE } from "@/lib/language";
import type { AudioElementListener } from "@/lib/server-speech-queue";
import { SquareIcon, Volume2Icon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";

export type SpeechEngine = "browser" | "server";

const reportFailure = () =>
  toast.error("This answer could not be read aloud.", {
    id: "chat-read-aloud",
  });

// The browser engine can speak once it has voices. Chrome fills them in
// asynchronously, so the snapshot follows voiceschanged. The server snapshot
// applies to the server render and hydration only, which leaves the button out
// of both.
const subscribeToVoices = (onChange: () => void) => {
  if (!("speechSynthesis" in window)) return () => {};
  const { speechSynthesis } = window;
  speechSynthesis.addEventListener("voiceschanged", onChange);
  return () => speechSynthesis.removeEventListener("voiceschanged", onChange);
};
const hasVoices = () =>
  "speechSynthesis" in window && window.speechSynthesis.getVoices().length > 0;
const onTheServer = () => false;
// The speech service never uses the browser's voices, so it does not watch them.
const ignoreVoices = () => () => {};

/**
 * Reads the sentences from the first, and those added to them later as they
 * arrive. `complete` says no more will be added: `onEnd` runs once all of them
 * have been heard, `onFailure` instead when they cannot be read.
 * `onHearingChange` learns whether the answer is being heard: not before its
 * first sentence starts, nor after the voice has read every sentence that has
 * arrived so far. Playback stops when the calling component unmounts, because
 * both engines' hooks stop when they unmount.
 */
const useReading = (
  speech: SpeechControls,
  sentences: string[],
  complete: boolean,
  onEnd: () => void,
  onFailure: () => void,
  onHearingChange?: (hearing: boolean) => void,
) => {
  const { activeIndex, enqueue, error, finish, paused, playFrom, speaking } =
    speech;
  // How many of the sentences the engine has. Strict Mode remounts with the
  // hook's sentences retained, so the replay only restarts playback instead of
  // queuing every sentence a second time.
  const queued = useRef(0);
  const finished = useRef(false);
  // Playback is idle before it starts, and between sentences that arrive
  // late, which is not the same as having ended.
  const started = useRef(false);
  // Whether any of the answer has been heard yet.
  const heard = useRef(false);
  const ended = useRef(false);

  useEffect(() => {
    if (sentences.length > queued.current) {
      sentences.slice(queued.current).forEach(enqueue);
      queued.current = sentences.length;
      // An engine that ran out of sentences resumes for them, which this
      // render has not seen yet, so its idleness no longer means the end.
      if (!speaking) started.current = false;
    }
    if (complete && !finished.current) {
      finished.current = true;
      finish();
    }
  }, [sentences, complete, speaking, enqueue, finish]);

  useEffect(() => {
    playFrom(0);
  }, [playFrom]);

  const hearing = activeIndex !== undefined;
  useEffect(() => {
    onHearingChange?.(hearing);
  }, [hearing, onHearingChange]);

  useEffect(() => {
    if (ended.current) return;
    if (hearing) heard.current = true;

    // Reading never pauses playback. A pause before anything was heard means
    // the browser blocked it, such as autoplay without a user gesture. Nothing
    // would resume it, so reading ends like it does on an error. A later pause
    // came from outside the page, such as a headset button, which can also
    // resume it.
    if (error || (paused && !heard.current)) {
      ended.current = true;
      onFailure();
    } else if (paused) {
      return;
    } else if (speaking) {
      started.current = true;
    } else if (started.current && complete) {
      ended.current = true;
      onEnd();
    }
  }, [hearing, error, paused, speaking, complete, onEnd, onFailure]);
};

interface ChatSpeechProps {
  sentences: string[];
  onReadEnd: () => void;
}

/** Reads the sentences and shows the stop button meanwhile. */
const ChatSpeech = ({
  speech,
  sentences,
  onReadEnd,
}: ChatSpeechProps & { speech: SpeechControls }) => {
  const failReading = useCallback(() => {
    reportFailure();
    onReadEnd();
  }, [onReadEnd]);
  // The button is only offered on an answer that has been written.
  const complete = true;
  useReading(speech, sentences, complete, onReadEnd, failReading);

  return (
    <MessageAction
      label="Stop reading"
      aria-label="Stop reading"
      onClick={onReadEnd}
    >
      {speech.buffering ? <Spinner /> : <SquareIcon />}
    </MessageAction>
  );
};

// One component per engine, so only the selected engine's hook mounts. An idle
// browser hook would otherwise take speechSynthesis from another page.
const ServerChatSpeech = (props: ChatSpeechProps) => {
  const speech = useServerSpeech({ language: DEFAULT_LANGUAGE });
  return <ChatSpeech {...props} speech={speech} />;
};

const BrowserChatSpeech = (props: ChatSpeechProps) => {
  const speech = useSpeechSynthesis(null);
  return <ChatSpeech {...props} speech={speech} />;
};

interface SpeakAnswerProps {
  /** The answer's Markdown, so far. */
  text: string;
  /** The ISO 639-1 code of the language the answer is read in. */
  language: string;
  /** Whether the answer has been written to its end. */
  complete: boolean;
  onEnd: () => void;
  onFailure: () => void;
  /**
   * Learns whether a sentence of the answer is being heard: not while the
   * voice waits for more of it, such as while a tool runs after announcing it.
   */
  onHearingChange?: (hearing: boolean) => void;
  /**
   * Learns of the <audio> element the server voice plays through. The
   * browser's voices play through none.
   */
  onAudioElement?: AudioElementListener;
}

type AnswerSpeechProps = Omit<SpeakAnswerProps, "text"> & {
  sentences: string[];
};

const ServerAnswerSpeech = ({
  sentences,
  language,
  complete,
  onEnd,
  onFailure,
  onHearingChange,
  onAudioElement,
}: AnswerSpeechProps) => {
  useReading(
    useServerSpeech({ language }, onAudioElement),
    sentences,
    complete,
    onEnd,
    onFailure,
    onHearingChange,
  );
  return null;
};

const BrowserAnswerSpeech = ({
  sentences,
  language,
  complete,
  onEnd,
  onFailure,
  onHearingChange,
}: AnswerSpeechProps) => {
  useReading(
    useSpeechSynthesis(language),
    sentences,
    complete,
    onEnd,
    onFailure,
    onHearingChange,
  );
  return null;
};

/** How long to wait for the browser's voices before taking it to have none. */
export const VOICES_TIMEOUT_MS = 2000;

type BrowserVoice = "loading" | "available" | "missing";

const browserVoiceFor = (language: string): BrowserVoice => {
  if (!("speechSynthesis" in window)) return "missing";
  if (window.speechSynthesis.getVoices().length === 0) return "loading";
  return hasVoiceFor(language) ? "available" : "missing";
};
const voicesLoading = (): BrowserVoice => "loading";

/**
 * Whether the browser has a voice for `language`. Chrome fills its voices in
 * asynchronously, so an empty list is still loading until `voiceschanged`
 * fills it, or until `VOICES_TIMEOUT_MS` passes without it, as on Linux
 * without a speech backend.
 */
const useBrowserVoice = (language: string): BrowserVoice => {
  const voice = useSyncExternalStore(
    subscribeToVoices,
    () => browserVoiceFor(language),
    voicesLoading,
  );
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (voice !== "loading") return;
    const timer = setTimeout(() => setTimedOut(true), VOICES_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [voice]);

  return voice === "loading" && timedOut ? "missing" : voice;
};

/**
 * Reads with the browser's voice for the answer's language once its voices
 * have loaded, and fails without one.
 */
const BrowserAnswerSpeechWhenVoiced = (props: AnswerSpeechProps) => {
  const voice = useBrowserVoice(props.language);
  if (voice === "loading") return null;
  if (voice === "missing") return <NothingToSpeak onDone={props.onFailure} />;
  return <BrowserAnswerSpeech {...props} />;
};

/** Ends at once: an answer without prose, such as a status change, has nothing to read. */
const NothingToSpeak = ({ onDone }: { onDone: () => void }) => {
  useEffect(() => {
    onDone();
  }, [onDone]);
  return null;
};

/**
 * Reads a chat answer aloud in `language` while mounted, the way the
 * read-aloud button does, and shows nothing. While the answer is still being
 * written, each sentence is read as soon as it is complete. The server voice
 * reads it when it speaks the language, and otherwise the browser's own voices
 * for it do. Without either, the answer cannot be read.
 */
export const SpeakAnswer = ({
  serverLanguages,
  text,
  language,
  complete,
  onEnd,
  onFailure,
  onHearingChange,
  onAudioElement,
}: SpeakAnswerProps & {
  /** The languages the server voice reads. */
  serverLanguages: string[];
}) => {
  const sentences = useMemo(
    () =>
      complete
        ? spokenSentences(text, language)
        : completeSentences(text, language),
    [text, language, complete],
  );

  if (sentences.length === 0) {
    return complete ? <NothingToSpeak onDone={onEnd} /> : null;
  }
  const props = {
    sentences,
    language,
    complete,
    onEnd,
    onFailure,
    onHearingChange,
    onAudioElement,
  };
  return serverLanguages.includes(language) ? (
    <ServerAnswerSpeech {...props} />
  ) : (
    <BrowserAnswerSpeechWhenVoiced {...props} />
  );
};

interface ReadAloudProps {
  engine: SpeechEngine;
  /** The answer's Markdown. */
  text: string;
  /** Whether this answer is the one being read. */
  reading: boolean;
  onRead: () => void;
  onReadEnd: () => void;
}

/** The button that reads a chat answer aloud, at 1.0x and as English. */
export const ReadAloud = ({
  engine,
  text,
  reading,
  onRead,
  onReadEnd,
}: ReadAloudProps) => {
  const browserCanSpeak = useSyncExternalStore(
    engine === "browser" ? subscribeToVoices : ignoreVoices,
    engine === "browser" ? hasVoices : onTheServer,
    onTheServer,
  );
  const sentences = useMemo(() => spokenSentences(text), [text]);

  if (sentences.length === 0 || (engine === "browser" && !browserCanSpeak)) {
    return null;
  }

  if (!reading) {
    return (
      <MessageAction
        label="Read aloud"
        aria-label="Read aloud"
        onClick={onRead}
      >
        <Volume2Icon />
      </MessageAction>
    );
  }

  return engine === "server" ? (
    <ServerChatSpeech sentences={sentences} onReadEnd={onReadEnd} />
  ) : (
    <BrowserChatSpeech sentences={sentences} onReadEnd={onReadEnd} />
  );
};
