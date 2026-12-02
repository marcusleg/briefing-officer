import {
  ReadAloud,
  SpeakAnswer,
  type SpeechEngine,
  VOICES_TIMEOUT_MS,
} from "@/components/chat/read-aloud";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState } from "react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAudio, installServerSpeech } from "../../helpers/server-speech";
import { installSpeechEngine } from "../../helpers/speech-synthesis";
import {
  type FakeStreamAudio,
  installStreamSpeech,
} from "../../helpers/stream-speech";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const ANSWER = "Alphabet rose. Analysts expected less.";

/** Holds the reading state the way Chat does, for a single answer. */
const Harness = ({
  engine,
  text = ANSWER,
}: {
  engine: SpeechEngine;
  text?: string;
}) => {
  const [reading, setReading] = useState(false);
  return (
    <ReadAloud
      engine={engine}
      text={text}
      reading={reading}
      onRead={() => setReading(true)}
      onReadEnd={() => setReading(false)}
    />
  );
};

/** Lets the fetch → blob → object URL chain run to completion. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const readAloud = () => screen.getByRole("button", { name: "Read aloud" });
const stopReading = () => screen.getByRole("button", { name: "Stop reading" });

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe("ReadAloud with the speech service", () => {
  it("reads the answer and stops on a second click", async () => {
    const speech = installServerSpeech();
    const user = userEvent.setup();
    render(<Harness engine="server" />);

    await user.click(readAloud());

    expect(speech.requested()).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);
    expect(speech.requests[0]).not.toHaveProperty("articleId");
    expect(speech.requests[0]).toMatchObject({ language: "en" });
    expect(screen.getByRole("status")).toBeInTheDocument();

    speech.requests[0].respond();
    await settle();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await user.click(stopReading());

    expect(readAloud()).toBeInTheDocument();
    expect(speech.requests[1].signal.aborted).toBe(true);
  });

  it("returns to idle once the answer has been read", async () => {
    const speech = installServerSpeech();
    const user = userEvent.setup();
    render(<Harness engine="server" />);

    await user.click(readAloud());
    speech.requests[0].respond();
    speech.requests[1].respond();
    await settle();
    act(() => speech.audio().finish());
    await settle();
    expect(stopReading()).toBeInTheDocument();
    act(() => speech.audio().finish());
    await settle();

    expect(readAloud()).toBeInTheDocument();
  });

  it("queues the sentences once under Strict Mode", async () => {
    const speech = installServerSpeech();
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Harness engine="server" />
      </StrictMode>,
    );

    await user.click(readAloud());
    const live = () => speech.requests.filter((r) => !r.signal.aborted);
    expect(live().map((r) => r.text)).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);

    for (const request of live()) request.respond();
    await settle();
    act(() => speech.audio().finish());
    await settle();
    act(() => speech.audio().finish());
    await settle();

    expect(readAloud()).toBeInTheDocument();
  });

  it("shows a toast and returns to idle when a clip fails", async () => {
    const speech = installServerSpeech();
    const user = userEvent.setup();
    render(<Harness engine="server" />);

    await user.click(readAloud());
    speech.requests[0].fail();
    await settle();

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "This answer could not be read aloud.",
      expect.anything(),
    );
    expect(readAloud()).toBeInTheDocument();
  });

  it("shows a toast and returns to idle when the browser blocks playback", async () => {
    const speech = installServerSpeech();
    const user = userEvent.setup();
    render(<Harness engine="server" />);

    await user.click(readAloud());
    FakeAudio.rejectNextPlay = "NotAllowedError";
    speech.requests[0].respond();
    await settle();

    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "This answer could not be read aloud.",
      expect.anything(),
    );
    expect(readAloud()).toBeInTheDocument();
  });

  it("does not watch the browser's voices", () => {
    const engine = installSpeechEngine();
    installServerSpeech();
    render(<Harness engine="server" />);

    expect(engine.addEventListener).not.toHaveBeenCalledWith(
      "voiceschanged",
      expect.anything(),
    );
  });

  it("renders nothing when the answer has nothing to read", () => {
    installServerSpeech();
    render(<Harness engine="server" text={"```\ncode\n```"} />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("ReadAloud with streamed speech", () => {
  it("returns to idle once the stream has played to its end", async () => {
    const speech = installStreamSpeech();
    const user = userEvent.setup();
    render(<Harness engine="server" />);

    await user.click(readAloud());
    await act(async () => {
      for (const request of speech.requests) request.respond();
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
    expect(speech.appended()).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);
    expect(stopReading()).toBeInTheDocument();

    act(() => speech.audio().playToEnd());

    expect(readAloud()).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps reading through a pause from outside the page", async () => {
    const speech = installStreamSpeech();
    const user = userEvent.setup();
    render(<Harness engine="server" />);

    await user.click(readAloud());
    await act(async () => {
      for (const request of speech.requests) request.respond();
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });

    // A headset button or the media notification pauses the element.
    act(() => speech.audio().pause());
    expect(stopReading()).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();

    await act(() => speech.audio().play());
    act(() => speech.audio().playToEnd());

    expect(readAloud()).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("ReadAloud with the browser's voices", () => {
  it("renders nothing without speechSynthesis", () => {
    render(<Harness engine="browser" />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("reads the answer, stops on a second click and ends with the last sentence", async () => {
    const engine = installSpeechEngine();
    const user = userEvent.setup();
    render(<Harness engine="browser" />);

    await user.click(readAloud());
    expect(engine.spoken().map((utterance) => utterance.text)).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);
    expect(engine.spoken()[0].lang).toBe("en");

    await user.click(stopReading());
    // cancel() empties the engine's queue; playFrom also cancels, so the call
    // alone would prove nothing.
    expect(engine.spoken()).toEqual([]);
    expect(readAloud()).toBeInTheDocument();

    await user.click(readAloud());
    act(() => engine.spoken().at(-1)!.onend!());
    expect(readAloud()).toBeInTheDocument();
  });

  it("reads with the English voice", async () => {
    const english = { name: "Test Voice", lang: "en-US" };
    const engine = installSpeechEngine([
      { name: "Stimme", lang: "de-DE" },
      english,
    ]);
    const user = userEvent.setup();
    render(<Harness engine="browser" />);

    await user.click(readAloud());

    expect(engine.spoken()[0].voice).toBe(english);
  });

  it("renders nothing in a browser with no voices", () => {
    installSpeechEngine([]);
    render(<Harness engine="browser" />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the button once the browser's voices load", () => {
    const voices: unknown[] = [];
    const engine = installSpeechEngine(voices);
    render(<Harness engine="browser" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    voices.push({ name: "Test Voice", lang: "en-US" });
    const [, onVoicesChanged] = engine.addEventListener.mock.calls.find(
      ([type]) => type === "voiceschanged",
    )!;
    act(() => onVoicesChanged());

    expect(readAloud()).toBeInTheDocument();
  });
});

describe("SpeakAnswer while the answer is being written", () => {
  const callbacks = () => ({
    onEnd: vi.fn(),
    onFailure: vi.fn(),
    onHearingChange: vi.fn(),
    onAudioElement: vi.fn(),
  });

  /**
   * Renders the answer as it was written so far, returning a rerender for
   * more. The server engine is a server voice that reads English.
   */
  const speak = (
    engine: SpeechEngine,
    {
      onEnd,
      onFailure,
      onHearingChange,
      onAudioElement,
    }: ReturnType<typeof callbacks>,
    {
      language = "en",
      serverLanguages = engine === "server" ? ["en"] : [],
    } = {},
  ) => {
    const answer = (text: string, complete = false) => (
      <SpeakAnswer
        serverLanguages={serverLanguages}
        text={text}
        language={language}
        complete={complete}
        onEnd={onEnd}
        onFailure={onFailure}
        onHearingChange={onHearingChange}
        onAudioElement={onAudioElement}
      />
    );
    const { rerender } = render(answer(""));
    return (text: string, complete?: boolean) =>
      rerender(answer(text, complete));
  };

  it("reads each sentence once it is complete, and ends after the last", async () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading);

    write("Alphabet rose. Analysts");
    expect(speech.requested()).toEqual(["Alphabet rose."]);

    write("Alphabet rose. Analysts expected less.");
    expect(speech.requested()).toEqual(["Alphabet rose."]);

    speech.requests[0].respond();
    await settle();
    expect(speech.audio().src).toBe("blob:Alphabet rose.");

    write("Alphabet rose. Analysts expected less.", true);
    expect(speech.requested()).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);

    speech.requests[1].respond();
    await settle();
    act(() => speech.audio().finish());
    await settle();
    expect(reading.onEnd).not.toHaveBeenCalled();

    act(() => speech.audio().finish());
    await settle();
    expect(reading.onEnd).toHaveBeenCalledTimes(1);
    expect(reading.onFailure).not.toHaveBeenCalled();
  });

  it("tells when the answer starts to be heard, keeps telling so from sentence to sentence, and hands over the server voice's element", async () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading);

    write("Alphabet rose. Analysts expected less.", true);
    expect(reading.onHearingChange).not.toHaveBeenCalledWith(true);

    speech.requests[0].respond();
    await settle();
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);
    expect(reading.onAudioElement).toHaveBeenCalledExactlyOnceWith(
      speech.audio(),
    );

    speech.requests[1].respond();
    act(() => speech.audio().finish());
    await settle();
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);
  });

  it("tells when the voice falls silent to wait for more of the answer", async () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading);

    // A finished announcement of a tool call ends its paragraph.
    write("Let me look.\n\n");
    expect(speech.requested()).toEqual(["Let me look."]);
    speech.requests[0].respond();
    await settle();
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);

    act(() => speech.audio().finish());
    await settle();
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(false);
    expect(reading.onEnd).not.toHaveBeenCalled();

    write("Let me look.\n\nA comet was seen.", true);
    speech.requests[1].respond();
    await settle();
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);
  });

  it.each([
    {
      name: "says it is waiting",
      reachEnd: (audio: FakeStreamAudio) => audio.playToEnd(),
    },
    {
      name: "only reports reaching the end",
      reachEnd: (audio: FakeStreamAudio) => audio.advanceTo(audio.source!.end),
    },
  ])(
    "tells when the streamed voice falls silent to wait for more of the answer, when the browser $name",
    async ({ reachEnd }) => {
      const speech = installStreamSpeech();
      const reading = callbacks();
      const write = speak("server", reading);
      const flush = () =>
        act(async () => {
          for (const request of speech.requests) request.respond();
          for (let i = 0; i < 5; i++) {
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        });

      write("Let me look.\n\n");
      await flush();
      expect(speech.appended()).toEqual(["Let me look."]);
      expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);

      act(() => reachEnd(speech.audio()));
      expect(reading.onHearingChange).toHaveBeenLastCalledWith(false);
      expect(reading.onEnd).not.toHaveBeenCalled();

      write("Let me look.\n\nA comet was seen.", true);
      await flush();
      expect(speech.appended()).toEqual(["Let me look.", "A comet was seen."]);
      // Playing on into the sentence that arrived.
      const audio = speech.audio();
      act(() => audio.advanceTo(audio.currentTime + 0.1));
      expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);
    },
  );

  it("tells when the browser's voice falls silent to wait for more of the answer", () => {
    const engine = installSpeechEngine();
    const reading = callbacks();
    const write = speak("browser", reading);

    write("Let me look.\n\n");
    act(() => engine.spoken()[0].onstart!());
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);

    act(() => engine.spoken()[0].onend!());
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(false);

    write("Let me look.\n\nA comet was seen.", true);
    act(() => engine.spoken().at(-1)!.onstart!());
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);
  });

  it("tells when the browser's voice starts to read the answer", () => {
    const engine = installSpeechEngine();
    const reading = callbacks();
    const write = speak("browser", reading);

    write("Alphabet rose.", true);
    expect(reading.onHearingChange).not.toHaveBeenCalledWith(true);

    act(() => engine.spoken()[0].onstart!());
    expect(reading.onHearingChange).toHaveBeenLastCalledWith(true);
    expect(reading.onAudioElement).not.toHaveBeenCalled();
  });

  it("waits for the rest of the answer after reading what was complete", async () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading);

    write("Alphabet rose. Analysts");
    speech.requests[0].respond();
    await settle();
    act(() => speech.audio().finish());
    await settle();
    expect(reading.onEnd).not.toHaveBeenCalled();

    write("Alphabet rose. Analysts expected less.", true);
    expect(speech.requested()).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);
    expect(reading.onEnd).not.toHaveBeenCalled();

    speech.requests[1].respond();
    await settle();
    act(() => speech.audio().finish());
    await settle();
    expect(reading.onEnd).toHaveBeenCalledTimes(1);
  });

  it("ends once the answer is complete when everything has been read", async () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading);

    write("Alphabet rose.\n\nSources:\n\n- [Alphabet");
    speech.requests.forEach((request) => request.respond());
    await settle();
    act(() => speech.audio().finish());
    await settle();
    act(() => speech.audio().finish());
    await settle();
    expect(reading.onEnd).not.toHaveBeenCalled();

    write(
      "Alphabet rose.\n\nSources:\n\n- [Alphabet beats estimates](/feed/1/article/2/text-summary)",
      true,
    );

    expect(speech.requested()).toEqual(["Alphabet rose.", "Sources:"]);
    expect(reading.onEnd).toHaveBeenCalledTimes(1);
  });

  it("queues each sentence once under Strict Mode", () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const answer = (text: string, complete = false) => (
      <StrictMode>
        <SpeakAnswer
          serverLanguages={["en"]}
          text={text}
          language="en"
          complete={complete}
          {...reading}
        />
      </StrictMode>
    );
    const { rerender } = render(answer("Alphabet rose. Analysts"));
    rerender(answer("Alphabet rose. Analysts expected less.", true));

    expect(
      speech.requests.filter((r) => !r.signal.aborted).map((r) => r.text),
    ).toEqual(["Alphabet rose.", "Analysts expected less."]);
  });

  it("never reads a citation while it is being written", () => {
    const speech = installServerSpeech();
    const write = speak("server", callbacks());
    const answer =
      "Growth was strong.\n\n- [U.S. Economy Grows](/feed/1/article/3/text-summary)\n- [Alphabet. Beats](/feed/1/article/2/text-summary)";

    for (let end = 1; end <= answer.length; end++) {
      write(answer.slice(0, end));
    }
    write(answer, true);

    expect(speech.requested()).toEqual(["Growth was strong."]);
  });

  it("ends at once when the finished answer has nothing to read", () => {
    installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading);

    write("```js\nconst a = 1;");
    expect(reading.onEnd).not.toHaveBeenCalled();

    write("```js\nconst a = 1;\n```", true);
    expect(reading.onEnd).toHaveBeenCalledTimes(1);
  });

  it("streams sentences into the stream as they complete", async () => {
    const speech = installStreamSpeech();
    const reading = callbacks();
    const write = speak("server", reading);
    const respondAll = () =>
      act(async () => {
        for (const request of speech.requests) {
          if (!request.settled) request.respond();
        }
        for (let i = 0; i < 5; i++) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      });

    write("Alphabet rose. Analysts");
    await respondAll();
    expect(speech.appended()).toEqual(["Alphabet rose."]);
    act(() => speech.audio().playToEnd());
    expect(reading.onEnd).not.toHaveBeenCalled();

    write("Alphabet rose. Analysts expected less.", true);
    await respondAll();
    expect(speech.appended()).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);
    act(() => speech.audio().playToEnd());

    expect(reading.onEnd).toHaveBeenCalledTimes(1);
    expect(reading.onFailure).not.toHaveBeenCalled();
  });

  it("speaks each sentence with the browser's voices once it is complete", () => {
    const engine = installSpeechEngine();
    const reading = callbacks();
    const write = speak("browser", reading);

    write("Alphabet rose. Analysts");
    expect(engine.allSpoken().map((u) => u.text)).toEqual(["Alphabet rose."]);

    act(() => engine.spoken()[0].onstart!());
    act(() => engine.spoken()[0].onend!());
    expect(reading.onEnd).not.toHaveBeenCalled();

    write("Alphabet rose. Analysts expected less.", true);
    expect(engine.allSpoken().map((u) => u.text)).toEqual([
      "Alphabet rose.",
      "Analysts expected less.",
    ]);
    expect(reading.onEnd).not.toHaveBeenCalled();

    act(() => engine.spoken().at(-1)!.onend!());
    expect(reading.onEnd).toHaveBeenCalledTimes(1);
  });
  it("reads an answer with the server voice when it speaks the answer's language", async () => {
    const speech = installServerSpeech();
    const reading = callbacks();
    const write = speak("server", reading, {
      language: "de",
      serverLanguages: ["en", "de"],
    });

    write("Die Aktie stieg. Analysten erwarteten weniger.", true);

    expect(speech.requested()).toEqual([
      "Die Aktie stieg.",
      "Analysten erwarteten weniger.",
    ]);
    expect(speech.requests[0]).toMatchObject({ language: "de" });
  });

  it("reads an answer with the browser's voice for its language when the server voice cannot", () => {
    const server = installServerSpeech();
    const engine = installSpeechEngine([
      { name: "English", lang: "en-US" },
      { name: "German", lang: "de-DE" },
    ]);
    const write = speak("server", callbacks(), { language: "de" });

    write("Die Aktie stieg.", true);

    expect(server.requested()).toEqual([]);
    const [utterance] = engine.spoken();
    expect(utterance.text).toBe("Die Aktie stieg.");
    expect(utterance.lang).toBe("de");
    expect(utterance.voice).toMatchObject({ name: "German" });
  });

  it("waits for the browser's voices to load before choosing one", () => {
    installServerSpeech();
    const voices: { name: string; lang: string }[] = [];
    const engine = installSpeechEngine(voices);
    const reading = callbacks();
    const write = speak("server", reading, { language: "de" });

    write("Die Aktie stieg.", true);
    expect(reading.onFailure).not.toHaveBeenCalled();
    expect(engine.spoken()).toEqual([]);

    voices.push({ name: "German", lang: "de-DE" });
    const [, onVoicesChanged] = engine.addEventListener.mock.calls.find(
      ([type]) => type === "voiceschanged",
    )!;
    act(() => onVoicesChanged());

    expect(engine.spoken().map((u) => u.text)).toEqual(["Die Aktie stieg."]);
    expect(reading.onFailure).not.toHaveBeenCalled();
  });

  it("fails when the browser's voices never load", () => {
    vi.useFakeTimers();
    try {
      installServerSpeech();
      installSpeechEngine([]);
      const reading = callbacks();
      const write = speak("server", reading, { language: "de" });

      write("Die Aktie stieg.", true);
      act(() => vi.advanceTimersByTime(VOICES_TIMEOUT_MS - 1));
      expect(reading.onFailure).not.toHaveBeenCalled();

      act(() => vi.advanceTimersByTime(1));
      expect(reading.onFailure).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails when neither the server voice nor the browser speaks the answer's language", () => {
    installServerSpeech();
    installSpeechEngine([{ name: "English", lang: "en-US" }]);
    const reading = callbacks();
    const write = speak("server", reading, { language: "de" });

    write("Die Aktie stieg.", true);

    expect(reading.onFailure).toHaveBeenCalledTimes(1);
    expect(reading.onEnd).not.toHaveBeenCalled();
  });
});
