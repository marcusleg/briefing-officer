"use client";

import { MessageAction } from "@/components/ai-elements/message";
import { Spinner } from "@/components/ui/spinner";
import type { SpeechControls } from "@/hooks/speech-controls";
import { useServerSpeech } from "@/hooks/use-server-speech";
import { useSpeechSynthesis } from "@/hooks/use-speech-synthesis";
import { completeSentences, spokenSentences } from "@/lib/chat-speech-text";
import { SquareIcon, Volume2Icon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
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
 * have been heard, `onFailure` instead when they cannot be read. Playback
 * stops when the calling component unmounts, because both engines' hooks stop
 * when they unmount.
 */
const useReading = (
  speech: SpeechControls,
  sentences: string[],
  complete: boolean,
  onEnd: () => void,
  onFailure: () => void,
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

  useEffect(() => {
    if (ended.current) return;
    if (activeIndex !== undefined) heard.current = true;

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
  }, [activeIndex, error, paused, speaking, complete, onEnd, onFailure]);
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
  const speech = useServerSpeech();
  return <ChatSpeech {...props} speech={speech} />;
};

const BrowserChatSpeech = (props: ChatSpeechProps) => {
  const speech = useSpeechSynthesis(null);
  return <ChatSpeech {...props} speech={speech} />;
};

interface SpeakAnswerProps {
  /** The answer's Markdown, so far. */
  text: string;
  /** Whether the answer has been written to its end. */
  complete: boolean;
  onEnd: () => void;
  onFailure: () => void;
}

type AnswerSpeechProps = Omit<SpeakAnswerProps, "text"> & {
  sentences: string[];
};

const ServerAnswerSpeech = ({
  sentences,
  complete,
  onEnd,
  onFailure,
}: AnswerSpeechProps) => {
  useReading(useServerSpeech(), sentences, complete, onEnd, onFailure);
  return null;
};

const BrowserAnswerSpeech = ({
  sentences,
  complete,
  onEnd,
  onFailure,
}: AnswerSpeechProps) => {
  useReading(useSpeechSynthesis(null), sentences, complete, onEnd, onFailure);
  return null;
};

/** Ends at once: an answer without prose, such as a status change, has nothing to read. */
const NothingToSpeak = ({ onDone }: { onDone: () => void }) => {
  useEffect(() => {
    onDone();
  }, [onDone]);
  return null;
};

/**
 * Reads a chat answer aloud while mounted, the way the read-aloud button does,
 * and shows nothing. While the answer is still being written, each sentence is
 * read as soon as it is complete. Without the browser's voices, where they
 * would read it, the answer cannot be read.
 */
export const SpeakAnswer = ({
  engine,
  text,
  complete,
  onEnd,
  onFailure,
}: SpeakAnswerProps & { engine: SpeechEngine }) => {
  const sentences = useMemo(
    () => (complete ? spokenSentences(text) : completeSentences(text)),
    [text, complete],
  );

  if (sentences.length === 0) {
    return complete ? <NothingToSpeak onDone={onEnd} /> : null;
  }
  if (engine === "server") {
    return (
      <ServerAnswerSpeech
        sentences={sentences}
        complete={complete}
        onEnd={onEnd}
        onFailure={onFailure}
      />
    );
  }
  if (!hasVoices()) {
    return <NothingToSpeak onDone={onFailure} />;
  }
  return (
    <BrowserAnswerSpeech
      sentences={sentences}
      complete={complete}
      onEnd={onEnd}
      onFailure={onFailure}
    />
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
