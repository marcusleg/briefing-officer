"use client";

import { PromptInputButton } from "@/components/ai-elements/prompt-input";
import { SpeakAnswer } from "@/components/chat/read-aloud";
import { Button } from "@/components/ui/button";
import { useScreenWakeLock } from "@/hooks/use-screen-wake-lock";
import { messageText } from "@/lib/ai/chat/conversation";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import { DEFAULT_LANGUAGE } from "@/lib/language";
import { VoiceListener, type VoiceListenerFailure } from "@/lib/voice-listener";
import type { ChatStatus } from "ai";
import { AudioLinesIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

const FAILURE_MESSAGES: Record<VoiceListenerFailure, string> = {
  unavailable: "Voice Mode could not start.",
  microphone: "Voice Mode needs your microphone.",
  transcription: "Your question could not be understood.",
};

const reportFailure = (message: string) =>
  toast.error(message, { id: "chat-voice-mode" });

/** The button next to Send that turns Voice Mode on. */
export const VoiceModeButton = ({
  disabled,
  onClick,
}: {
  disabled: boolean;
  onClick: () => void;
}) => (
  <PromptInputButton
    aria-label="Voice Mode"
    tooltip="Voice Mode"
    disabled={disabled}
    onClick={onClick}
  >
    <AudioLinesIcon />
  </PromptInputButton>
);

type Phase = "listening" | "transcribing" | "answering";

interface VoiceModeProps {
  /** Plays the tone and hears the mic; resumed already, and not closed here. */
  audioContext: AudioContext;
  /** The languages the server voice reads; the browser's voices read others. */
  serverSpeechLanguages: string[];
  messages: ChatUIMessage[];
  status: ChatStatus;
  /** Sends a question the reader spoke to the chat. */
  ask: (question: string) => void;
  /** Stops the answer being written. */
  stopAnswer: () => void;
  /** Voice Mode is over; the chat shows the prompt again. */
  onEnd: () => void;
}

/**
 * Voice Mode, while mounted: it listens for a spoken question, asks it, reads
 * the answer aloud and listens again, until the reader taps End, says nothing
 * for 30 seconds or something fails. It takes the prompt's place with a strip
 * that tells which of these it is doing. Unmounting ends it and releases the
 * mic, the request and the playback.
 */
export const VoiceMode = ({
  audioContext,
  serverSpeechLanguages,
  messages,
  status,
  ask,
  stopAnswer,
  onEnd,
}: VoiceModeProps) => {
  useScreenWakeLock();

  const [phase, setPhase] = useState<Phase>("listening");
  // How many messages the conversation held when the last question was asked:
  // the question is at that index and its answer right after it.
  const [askedAt, setAskedAt] = useState(0);
  // The answer is read in the language its question was asked in.
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);

  const listener = useRef<VoiceListener>(null);

  const handleQuestion = useEffectEvent(
    (question: string, questionLanguage: string) => {
      setAskedAt(messages.length);
      setLanguage(questionLanguage);
      setPhase("answering");
      ask(question);
    },
  );
  const handleFailure = useEffectEvent((failure: VoiceListenerFailure) => {
    reportFailure(FAILURE_MESSAGES[failure]);
    onEnd();
  });
  const handleSilence = useEffectEvent(() => onEnd());

  useEffect(() => {
    const voice = new VoiceListener(audioContext, {
      onTranscribing: () => setPhase("transcribing"),
      onQuestion: handleQuestion,
      onNothingHeard: () => setPhase("listening"),
      onSilence: handleSilence,
      onFailure: handleFailure,
    });
    listener.current = voice;
    void voice.listen();
    return () => voice.close();
  }, [audioContext]);

  // A failed answer shows its error in the conversation.
  const failed = phase === "answering" && status === "error";
  useEffect(() => {
    if (failed) onEnd();
  }, [failed, onEnd]);

  // The answer is read while it is being written, from its first complete
  // sentence on.
  const answer =
    phase === "answering" && status !== "error"
      ? messages[askedAt + 1]
      : undefined;
  const hasAnswer = answer?.role === "assistant";
  const answerText = hasAnswer ? messageText(answer) : "";
  const answerComplete = hasAnswer && status === "ready";

  const listenAgain = useCallback(() => {
    setPhase("listening");
    void listener.current?.listen();
  }, []);
  const failSpeaking = useCallback(() => {
    reportFailure("This answer could not be read aloud.");
    onEnd();
  }, [onEnd]);

  const end = () => {
    if (phase === "answering" && !answerComplete) stopAnswer();
    onEnd();
  };

  const label =
    phase === "listening"
      ? "Listening…"
      : answerText.trim() !== ""
        ? "Speaking…"
        : "Thinking…";

  return (
    <div className="bg-muted flex items-center justify-between gap-2 rounded-md border py-2 pr-2 pl-3">
      <span
        className="text-muted-foreground flex items-center gap-2 text-sm"
        role="status"
      >
        <AudioLinesIcon className="text-primary size-4" aria-hidden />
        {label}
      </span>
      <Button variant="outline" size="sm" onClick={end}>
        End
      </Button>
      {hasAnswer && (
        <SpeakAnswer
          key={answer.id}
          serverLanguages={serverSpeechLanguages}
          text={answerText}
          language={language}
          complete={answerComplete}
          onEnd={listenAgain}
          onFailure={failSpeaking}
        />
      )}
    </div>
  );
};
