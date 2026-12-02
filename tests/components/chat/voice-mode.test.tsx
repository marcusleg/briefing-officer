import { VoiceMode } from "@/components/chat/voice-mode";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import type { VoiceListenerEvents } from "@/lib/voice-listener";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChatStatus } from "ai";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listener = vi.hoisted(() => ({
  events: undefined as VoiceListenerEvents | undefined,
  listen: vi.fn(),
  close: vi.fn(),
}));

vi.mock("@/lib/voice-listener", () => ({
  VoiceListener: class {
    constructor(_context: AudioContext, events: VoiceListenerEvents) {
      listener.events = events;
    }
    listen = listener.listen;
    close = listener.close;
    loudness = () => 0;
  },
}));

// Reading aloud has its own tests; here it only needs to end or fail on cue.
vi.mock("@/components/chat/read-aloud", () => ({
  SpeakAnswer: ({
    text,
    language,
    complete,
    onEnd,
    onFailure,
    onHearingChange,
    onAudioElement,
  }: {
    text: string;
    language: string;
    complete: boolean;
    onEnd: () => void;
    onFailure: () => void;
    onHearingChange: (hearing: boolean) => void;
    onAudioElement: (element: HTMLAudioElement) => void;
  }) => (
    <div
      data-testid="speaking"
      data-complete={complete}
      data-language={language}
      data-text={text}
    >
      {text}
      <button onClick={() => onHearingChange(true)}>start reading</button>
      <button onClick={() => onHearingChange(false)}>wait for more</button>
      <button onClick={() => onAudioElement({} as HTMLAudioElement)}>
        play through an element
      </button>
      <button onClick={onEnd}>finish reading</button>
      <button onClick={onFailure}>fail reading</button>
    </div>
  ),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const message = (
  id: string,
  role: "user" | "assistant",
  text: string,
): ChatUIMessage => ({ id, role, parts: [{ type: "text", text }] });

const props = {
  audioContext: {} as AudioContext,
  serverSpeechLanguages: ["en"],
  messages: [] as ChatUIMessage[],
  status: "ready" as ChatStatus,
  ask: vi.fn(),
  stopAnswer: vi.fn(),
  onEnd: vi.fn(),
};

const status = () => screen.getByRole("status");
const events = () => listener.events!;

const wakeLock = { release: vi.fn(() => Promise.resolve()) };
const requestWakeLock = vi.fn(() => Promise.resolve(wakeLock));

beforeEach(() => {
  vi.clearAllMocks();
  listener.events = undefined;
  Object.defineProperty(navigator, "wakeLock", {
    value: { request: requestWakeLock },
    configurable: true,
  });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "wakeLock");
});

describe("VoiceMode", () => {
  it("starts listening with a tone and shows Listening…", () => {
    render(<VoiceMode {...props} />);

    expect(listener.listen).toHaveBeenCalledWith();
    expect(status()).toHaveTextContent("Listening…");
  });

  it("asks the transcribed question and shows Thinking… meanwhile", () => {
    const { rerender } = render(<VoiceMode {...props} />);

    act(() => events().onTranscribing());
    expect(status()).toHaveTextContent("Thinking…");

    act(() => events().onQuestion("What's new in science?", "en"));
    expect(props.ask).toHaveBeenCalledWith("What's new in science?");

    rerender(
      <VoiceMode
        {...props}
        status="streaming"
        messages={[
          message("u1", "user", "What's new in science?"),
          message("a1", "assistant", ""),
        ]}
      />,
    );
    expect(status()).toHaveTextContent("Thinking…");
  });

  it("reads the answer while it is being written", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    const question = message("u1", "user", "What's new?");

    rerender(
      <VoiceMode
        {...props}
        status="streaming"
        messages={[question, message("a1", "assistant", "A comet")]}
      />,
    );
    // Thinking until the voice is heard.
    expect(status()).toHaveTextContent("Thinking…");
    expect(screen.getByTestId("speaking")).toHaveTextContent("A comet");
    await user.click(screen.getByRole("button", { name: "start reading" }));
    expect(status()).toHaveTextContent("Speaking…");
    expect(screen.getByTestId("speaking")).toHaveAttribute(
      "data-complete",
      "false",
    );

    rerender(
      <VoiceMode
        {...props}
        messages={[question, message("a1", "assistant", "A comet was seen.")]}
      />,
    );
    expect(screen.getByTestId("speaking")).toHaveTextContent(
      "A comet was seen.",
    );
    expect(screen.getByTestId("speaking")).toHaveAttribute(
      "data-complete",
      "true",
    );
  });

  it("follows the voice once it can be measured, and breathes until then", async () => {
    const user = userEvent.setup();
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    const audioContext = {
      destination: {},
      createAnalyser: () => ({
        ...node(),
        getFloatTimeDomainData: vi.fn(),
      }),
      createMediaElementSource: node,
    } as unknown as AudioContext;
    const { rerender } = render(
      <VoiceMode {...props} audioContext={audioContext} />,
    );
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        audioContext={audioContext}
        messages={[
          message("u1", "user", "What's new?"),
          message("a1", "assistant", "A comet was seen."),
        ]}
      />,
    );
    const disc = () => document.querySelector("[data-state]");

    await user.click(screen.getByRole("button", { name: "start reading" }));
    expect(disc()).toHaveClass("motion-safe:animate-voice-breathe");

    await user.click(
      screen.getByRole("button", { name: "play through an element" }),
    );
    expect(disc()).not.toHaveClass("motion-safe:animate-voice-breathe");
  });

  it("reads the complete answer aloud, then listens again with a tone", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    listener.listen.mockClear();

    rerender(
      <VoiceMode
        {...props}
        messages={[
          message("u1", "user", "What's new?"),
          message("a1", "assistant", "A comet was seen."),
        ]}
      />,
    );
    await user.click(screen.getByRole("button", { name: "start reading" }));
    expect(status()).toHaveTextContent("Speaking…");
    expect(screen.getByTestId("speaking")).toHaveTextContent(
      "A comet was seen.",
    );

    await user.click(screen.getByRole("button", { name: "finish reading" }));

    expect(status()).toHaveTextContent("Listening…");
    expect(listener.listen).toHaveBeenCalledWith();
    expect(props.onEnd).not.toHaveBeenCalled();
  });

  it("speaks the answer to the latest question, not an earlier one", () => {
    const earlier = [
      message("u1", "user", "Hi"),
      message("a1", "assistant", "Hello"),
    ];
    const { rerender } = render(<VoiceMode {...props} messages={earlier} />);
    act(() => events().onQuestion("What's new?", "en"));

    expect(screen.queryByTestId("speaking")).not.toBeInTheDocument();

    rerender(
      <VoiceMode
        {...props}
        messages={[
          ...earlier,
          message("u2", "user", "What's new?"),
          message("a2", "assistant", "A comet."),
        ]}
      />,
    );
    expect(screen.getByTestId("speaking")).toHaveTextContent("A comet.");
  });

  it("reads each answer in the language its question was asked in", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("Was gibt es Neues?", "de"));
    const german = [
      message("u1", "user", "Was gibt es Neues?"),
      message("a1", "assistant", "Ein Komet."),
    ];
    rerender(<VoiceMode {...props} messages={german} />);
    expect(screen.getByTestId("speaking")).toHaveAttribute(
      "data-language",
      "de",
    );

    await user.click(screen.getByRole("button", { name: "finish reading" }));
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        messages={[
          ...german,
          message("u2", "user", "What's new?"),
          message("a2", "assistant", "A comet."),
        ]}
      />,
    );
    expect(screen.getByTestId("speaking")).toHaveAttribute(
      "data-language",
      "en",
    );
  });

  it("reads an announcement the model has finished while its tool runs", () => {
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        status="streaming"
        messages={[
          message("u1", "user", "What's new?"),
          {
            id: "a1",
            role: "assistant",
            parts: [{ type: "text", text: "Let me look.", state: "done" }],
          },
        ]}
      />,
    );

    // The paragraph break completes its last sentence.
    expect(screen.getByTestId("speaking")).toHaveAttribute(
      "data-text",
      "Let me look.\n\n",
    );
  });

  it("thinks again while it waits for more of the answer after reading an announcement", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        status="streaming"
        messages={[
          message("u1", "user", "What's new?"),
          message("a1", "assistant", "Let me look."),
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "start reading" }));
    expect(status()).toHaveTextContent("Speaking…");

    await user.click(screen.getByRole("button", { name: "wait for more" }));
    expect(status()).toHaveTextContent("Thinking…");
  });

  it("asks at once but waits to read until a missing language is determined", () => {
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("Was gibt es Neues?", undefined));
    expect(props.ask).toHaveBeenCalledWith("Was gibt es Neues?");

    rerender(
      <VoiceMode
        {...props}
        status="streaming"
        messages={[
          message("u1", "user", "Was gibt es Neues?"),
          message("a1", "assistant", "Ein Komet."),
        ]}
      />,
    );
    expect(screen.queryByTestId("speaking")).not.toBeInTheDocument();
    expect(status()).toHaveTextContent("Thinking…");

    act(() => events().onLanguage("de"));
    expect(screen.getByTestId("speaking")).toHaveAttribute(
      "data-language",
      "de",
    );
  });

  it("keeps listening without asking when nothing was heard", () => {
    render(<VoiceMode {...props} />);

    act(() => events().onTranscribing());
    act(() => events().onNothingHeard());

    expect(status()).toHaveTextContent("Listening…");
    expect(props.ask).not.toHaveBeenCalled();
    expect(props.onEnd).not.toHaveBeenCalled();
  });

  it("ends after silence", () => {
    render(<VoiceMode {...props} />);

    act(() => events().onSilence());

    expect(props.onEnd).toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("ends with a toast when the mic is denied", () => {
    render(<VoiceMode {...props} />);

    act(() => events().onFailure("microphone"));

    expect(toast.error).toHaveBeenCalledWith(
      "Voice Mode needs your microphone.",
      expect.anything(),
    );
    expect(props.onEnd).toHaveBeenCalled();
  });

  it("ends with a toast when the answer cannot be read", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        messages={[
          message("u1", "user", "What's new?"),
          message("a1", "assistant", "A comet."),
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "fail reading" }));

    expect(toast.error).toHaveBeenCalledWith(
      "This answer could not be read aloud.",
      expect.anything(),
    );
    expect(props.onEnd).toHaveBeenCalled();
  });

  it("ends when the answer fails", () => {
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));

    rerender(<VoiceMode {...props} status="error" />);

    expect(props.onEnd).toHaveBeenCalled();
  });

  it("stops the answer being written when End is tapped", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    rerender(<VoiceMode {...props} status="streaming" />);

    await user.click(screen.getByRole("button", { name: "End" }));

    expect(props.stopAnswer).toHaveBeenCalled();
    expect(props.onEnd).toHaveBeenCalled();
  });

  it("stops the answer being written when End is tapped while it is read", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        status="streaming"
        messages={[
          message("u1", "user", "What's new?"),
          message("a1", "assistant", "A comet was seen. It"),
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "End" }));

    expect(props.stopAnswer).toHaveBeenCalled();
    expect(props.onEnd).toHaveBeenCalled();
  });

  it("does not stop an answer that has been written when End is tapped", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<VoiceMode {...props} />);
    act(() => events().onQuestion("What's new?", "en"));
    rerender(
      <VoiceMode
        {...props}
        messages={[
          message("u1", "user", "What's new?"),
          message("a1", "assistant", "A comet was seen."),
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "End" }));

    expect(props.stopAnswer).not.toHaveBeenCalled();
    expect(props.onEnd).toHaveBeenCalled();
  });

  it("closes the listener and releases the wake lock when it ends", async () => {
    const { unmount } = render(<VoiceMode {...props} />);
    await act(async () => {});
    expect(requestWakeLock).toHaveBeenCalledWith("screen");

    unmount();

    expect(listener.close).toHaveBeenCalled();
    expect(wakeLock.release).toHaveBeenCalled();
  });
});
