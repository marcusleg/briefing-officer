"use client";

import { PromptInputButton } from "@/components/ai-elements/prompt-input";
import { SpeakAnswer } from "@/components/chat/read-aloud";
import { VoiceDisc, type VoiceDiscState } from "@/components/chat/voice-disc";
import { Button } from "@/components/ui/button";
import { usePlaybackMeter } from "@/hooks/use-playback-meter";
import { useScreenWakeLock } from "@/hooks/use-screen-wake-lock";
import { spokenTextSoFar } from "@/lib/ai/chat/conversation";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import { DEFAULT_LANGUAGE } from "@/lib/language";
import {
  type QuestionLanguage,
  VoiceListener,
  type VoiceListenerFailure,
} from "@/lib/voice-listener";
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
  ref,
  disabled,
  onClick,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  disabled: boolean;
  onClick: () => void;
}) => (
  <PromptInputButton
    ref={ref}
    aria-label="Voice Mode"
    tooltip="Voice Mode"
    disabled={disabled}
    onClick={onClick}
  >
    <AudioLinesIcon />
  </PromptInputButton>
);

type Phase = "listening" | "transcribing" | "answering";

const LABELS: Record<VoiceDiscState, string> = {
  listening: "Listening…",
  thinking: "Thinking…",
  speaking: "Speaking…",
};

interface VoiceModeProps {
  /**
   * Plays the tone and the server voice, and hears the mic; resumed already,
   * and not closed here.
   */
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
 * for 30 seconds or something fails. It covers the conversation and the
 * prompt, which stay mounted beneath it, with a large disc that shows whose
 * turn it is and moves with the voice heard or spoken. Unmounting ends it and
 * releases the mic, the request and the playback.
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
  // The answer is read in the language its question was asked in. It is
  // undefined while that language is still being determined, and reading
  // waits for it.
  const [language, setLanguage] = useState<QuestionLanguage>(DEFAULT_LANGUAGE);
  // Whether a sentence of the answer is being heard. Otherwise the app thinks,
  // including while a tool runs after announcing it.
  const [hearing, setHearing] = useState(false);
  // Whether the voice reading the answer can be measured. Only the server
  // voice plays through an element, and only if the audio context takes it.
  const [voiceMeasured, setVoiceMeasured] = useState(false);

  const listener = useRef<VoiceListener>(null);

  // What had focus, the Voice Mode button, is covered now, so End takes it.
  const endButton = useRef<HTMLButtonElement>(null);
  useEffect(() => endButton.current?.focus(), []);
  const readerLoudness = useCallback(
    () => listener.current?.loudness() ?? 0,
    [],
  );
  const voiceMeter = usePlaybackMeter(audioContext);
  const { measure } = voiceMeter;
  const measureVoice = useCallback(
    (element: HTMLAudioElement) => setVoiceMeasured(measure(element)),
    [measure],
  );

  const handleQuestion = useEffectEvent(
    (question: string, questionLanguage: QuestionLanguage) => {
      setAskedAt(messages.length);
      setLanguage(questionLanguage);
      setHearing(false);
      setVoiceMeasured(false);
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
      onLanguage: setLanguage,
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
  const answerText = hasAnswer ? spokenTextSoFar(answer) : "";
  const answerComplete = hasAnswer && status === "ready";

  const listenAgain = useCallback(() => {
    setPhase("listening");
    setHearing(false);
    setVoiceMeasured(false);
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

  const discState: VoiceDiscState =
    phase === "listening" ? "listening" : hearing ? "speaking" : "thinking";
  // A voice that cannot be measured leaves the disc breathing.
  const loudness =
    discState === "listening"
      ? readerLoudness
      : discState === "speaking" && voiceMeasured
        ? voiceMeter.read
        : undefined;

  return (
    // Covers the conversation and the prompt, which stay mounted beneath it.
    <div className="bg-page absolute inset-0 z-10 flex items-center justify-center">
      {/* The disc sits at the center; the status and End hang below it
          without pushing it up. */}
      <div className="relative">
        <VoiceDisc state={discState} loudness={loudness} />
        <div className="absolute top-full left-1/2 flex -translate-x-1/2 flex-col items-center gap-6 pt-10">
          <p
            className="text-muted-foreground text-sm whitespace-nowrap"
            role="status"
          >
            {LABELS[discState]}
          </p>
          <Button ref={endButton} variant="outline" onClick={end}>
            End
          </Button>
        </div>
      </div>
      {hasAnswer && language !== undefined && (
        <SpeakAnswer
          key={answer.id}
          serverLanguages={serverSpeechLanguages}
          text={answerText}
          language={language}
          complete={answerComplete}
          onEnd={listenAgain}
          onFailure={failSpeaking}
          onHearingChange={setHearing}
          onAudioElement={measureVoice}
        />
      )}
    </div>
  );
};
