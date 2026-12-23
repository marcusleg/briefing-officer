/**
 * Plays text through a TTS service behind /api/speech as one
 * continuous stream.
 *
 * Sentences are synthesized one at a time, as in `ServerSpeechQueue`, but each
 * clip is appended to a single MediaSource instead of becoming its own source.
 * The <audio> element therefore plays one unbroken track: it never ends between
 * sentences, and a sentence that is still loading only makes it wait. Mobile
 * browsers keep a page in the background running while its media plays and
 * may suspend it once the media stops, so this is what lets the reading go on
 * with the screen off or in another app.
 *
 * Clips are appended strictly in order, so the stream always holds a run of
 * sentences without gaps, starting at the sentence it was opened for.
 */

import { MP3_IN_MP4_TYPES, Mp3Fmp4Muxer } from "@/lib/mp3-fmp4";
import {
  type AudioElementListener,
  INITIAL_SERVER_SPEECH_SNAPSHOT,
  requestSpeech,
  type ServerSpeechSnapshot,
  type SpeechQueue,
  type SpeechSubject,
} from "@/lib/speech-queue";
import { SpeechRequestWindow } from "@/lib/speech-request-window";

// How close to the end of the buffered audio a stall counts as having run out,
// rather than a seek or decoder hiccup the element recovers from on its own.
const END_TOLERANCE_SECONDS = 0.1;

/** How clips reach the SourceBuffer. */
export interface StreamFormat {
  /** The SourceBuffer's MIME type. */
  type: string;
  /** Returns a converter for one stream, from MP3 clips to the segments to append. */
  segmenter: () => (clip: Uint8Array) => Uint8Array[];
}

// Safari and every iOS browser run on WebKit, whose Media Source Extensions
// have not been tried with these streams, so they keep playing clip by clip.
// Blink browsers also name AppleWebKit, but add Chrome or Chromium.
const isWebKit = () =>
  typeof navigator !== "undefined" &&
  /AppleWebKit\//.test(navigator.userAgent) &&
  !/(Chrome|Chromium)\//.test(navigator.userAgent);

/**
 * The way this browser can stream MP3 through Media Source Extensions, or
 * undefined when it cannot or should not. Chromium takes MP3 as it is; Firefox
 * needs it repackaged as MP4.
 */
export const findStreamFormat = (): StreamFormat | undefined => {
  if (typeof MediaSource === "undefined" || isWebKit()) return undefined;

  if (MediaSource.isTypeSupported("audio/mpeg")) {
    return { type: "audio/mpeg", segmenter: () => (clip) => [clip] };
  }

  const type = MP3_IN_MP4_TYPES.find((candidate) =>
    MediaSource.isTypeSupported(candidate),
  );
  if (!type) return undefined;

  return {
    type,
    segmenter: () => {
      const muxer = new Mp3Fmp4Muxer();
      return (clip) => muxer.segments(clip);
    },
  };
};

// "ranDry" means playback stopped because it reached the last retained
// sentence, so the next enqueue() resumes it.
type Playback = "idle" | "playing" | "ranDry";

interface Stream {
  /** The sentence the stream starts with. */
  base: number;
  /** Where each appended sentence sits on the media timeline, from `base`. */
  bounds: { start: number; end: number }[];
  /** Set by a decode or append error; the next playFrom() opens a new stream. */
  broken: boolean;
  buffer: SourceBuffer | undefined;
  /** The sentence being appended, while its segments go in one by one. */
  appending: number | undefined;
  pending: Uint8Array[];
  segment: (clip: Uint8Array) => Uint8Array[];
  source: MediaSource;
  url: string;
}

export class StreamSpeechQueue implements SpeechQueue {
  private readonly format: StreamFormat;
  // Holds the clips not yet appended. An appended clip lives on in the
  // SourceBuffer.
  private readonly window: SpeechRequestWindow<Uint8Array>;
  private stream: Stream | undefined;
  // The sentence playing, or the one playback is waiting for.
  private position = 0;
  private playback: Playback = "idle";
  // A sentence playFrom() asked for that is not in the stream yet. Playback
  // seeks to it once it is appended.
  private target: number | undefined;
  // True while the element has played everything appended and waits for more.
  private starved = false;
  // Set once the whole text has been enqueued.
  private finished = false;
  // True while the element is held: paused from outside the page, blocked by
  // the browser or stopped by a failure. Clips do not start it meanwhile.
  private paused = false;
  private element: HTMLAudioElement | undefined;
  private snapshot = INITIAL_SERVER_SPEECH_SNAPSHOT;
  private listeners = new Set<() => void>();

  private readonly onAudioElement: AudioElementListener | undefined;

  constructor(
    subject: SpeechSubject,
    format: StreamFormat,
    onAudioElement?: AudioElementListener,
  ) {
    this.format = format;
    this.onAudioElement = onAudioElement;
    this.window = new SpeechRequestWindow(async (sentence, signal) => {
      const response = await requestSpeech(subject, sentence, signal);
      return new Uint8Array(await response.arrayBuffer());
    }, this.handleSettled);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  enqueue = (sentence: string) => {
    this.window.add(sentence);

    if (this.playback === "ranDry") {
      this.playback = "playing";
      this.position = this.appendedEnd();
      this.update({ buffering: true });
    }

    if (this.playback === "playing") {
      this.prefetch();
    }
  };

  finish = () => {
    this.finished = true;
    this.update();
    this.endIfComplete();
  };

  playFrom = (index: number) => {
    // A stream cannot hold sentences before the one it started with, and a
    // broken one cannot be appended to, so either needs replacing.
    if (!this.stream || this.stream.broken || index < this.stream.base) {
      this.closeStream();
      this.openStream(index);
      this.window.dropBefore(index);
    }
    // The stream needs every sentence up to the one asked for, so the window
    // starts at the first one missing from it.
    this.window.restart(this.appendedEnd(), index);

    this.playback = "playing";
    this.position = index;
    this.paused = false;
    this.update({ activeIndex: undefined, failed: false, heard: false });

    if (index >= this.window.length) {
      this.playback = "ranDry";
      this.target = undefined;
      this.starved = true;
      this.update({ buffering: false });
      return;
    }

    const stream = this.stream!;
    const bound = stream.bounds[index - stream.base];
    if (bound) {
      this.target = undefined;
      this.starved = false;
      this.audio().currentTime = bound.start;
      this.update({ buffering: false });
      this.startElement();
    } else {
      // Playback starts once the sentence is appended. Starting it now could
      // replay the stream from its beginning, since play() rewinds an element
      // that has reached its end.
      this.target = index;
      this.starved = true;
      this.update({ buffering: true });
    }

    this.prefetch();
    this.appendNext();
  };

  dispose = () => {
    this.playback = "idle";
    this.target = undefined;
    this.starved = false;

    this.window.clear();
    this.closeStream();

    this.update({ activeIndex: undefined, buffering: false });
  };

  /** Publishes the patch, with `ended` worked out from `finished` and `playback`. */
  private update(patch: Partial<Omit<ServerSpeechSnapshot, "ended">> = {}) {
    const ended = this.finished && this.playback === "ranDry";
    this.snapshot = { ...this.snapshot, ...patch, ended };
    for (const listener of this.listeners) listener();
  }

  private audio() {
    if (!this.element) {
      const element = new Audio();
      element.addEventListener("playing", this.handlePlaying);
      element.addEventListener("timeupdate", this.handleTimeUpdate);
      element.addEventListener("waiting", this.handleWaiting);
      element.addEventListener("ended", this.handleEnded);
      element.addEventListener("play", this.handlePlay);
      element.addEventListener("pause", this.handlePause);
      element.addEventListener("error", this.handleError);
      this.element = element;
      this.onAudioElement?.(element);
    }
    return this.element;
  }

  /** The sentence after the last one appended. */
  private appendedEnd() {
    return this.stream ? this.stream.base + this.stream.bounds.length : 0;
  }

  private openStream(base: number) {
    const source = new MediaSource();
    const stream: Stream = {
      appending: undefined,
      base,
      bounds: [],
      broken: false,
      buffer: undefined,
      pending: [],
      segment: this.format.segmenter(),
      source,
      url: URL.createObjectURL(source),
    };
    this.stream = stream;

    source.addEventListener(
      "sourceopen",
      () => {
        if (this.stream !== stream) return;
        try {
          const buffer = source.addSourceBuffer(this.format.type);
          // Each segment follows the one before, whatever timestamps it has.
          buffer.mode = "sequence";
          buffer.addEventListener("updateend", () =>
            this.handleUpdateEnd(stream),
          );
          buffer.addEventListener("error", () => this.breakStream(stream));
          stream.buffer = buffer;
        } catch {
          this.breakStream(stream);
          return;
        }
        this.appendNext();
      },
      { once: true },
    );

    this.audio().src = stream.url;
  }

  private closeStream() {
    const stream = this.stream;
    if (!stream) return;
    this.stream = undefined;
    this.element?.pause();
    this.element?.removeAttribute("src");
    this.element?.load();
    URL.revokeObjectURL(stream.url);
  }

  /** Whether the element still plays the current stream. */
  private playsStream() {
    return this.stream !== undefined && this.element?.src === this.stream.url;
  }

  private isCurrent() {
    return this.playback === "playing" && this.playsStream();
  }

  /** The appended sentence at `time` on the media timeline. */
  private indexAt(time: number) {
    const stream = this.stream;
    if (!stream) return undefined;
    for (let offset = stream.bounds.length - 1; offset >= 0; offset--) {
      if (stream.bounds[offset].start <= time) return stream.base + offset;
    }
    return undefined;
  }

  private handlePlaying = () => {
    if (!this.isCurrent()) return;
    this.starved = false;
    this.track();
  };

  private handleTimeUpdate = () => {
    if (this.isCurrent()) this.track();
  };

  /** Follows the element from sentence to sentence. */
  private track() {
    if (this.target !== undefined || this.starved || this.element!.paused) {
      return;
    }
    const index = this.indexAt(this.element!.currentTime);
    if (index === undefined) return;

    if (index !== this.snapshot.activeIndex || this.snapshot.buffering) {
      this.update({ activeIndex: index, buffering: false, heard: true });
    }
    if (index !== this.position) {
      this.position = index;
      this.prefetch();
    }
  }

  // Only shows the spinner. Browsers do not reliably report running out of
  // data, so the end of what can be played is signaled by ending the stream.
  private handleWaiting = () => {
    if (!this.isCurrent() || this.snapshot.failed) return;
    const end = this.stream!.bounds.at(-1)?.end ?? 0;
    if (
      this.target === undefined &&
      this.element!.currentTime < end - END_TOLERANCE_SECONDS
    ) {
      return;
    }
    this.starved = true;
    this.update({ buffering: true });
  };

  // The stream is ended once it cannot grow: the whole text is in it, or the
  // next sentence failed. Until then the element waits at the end of what it
  // has rather than stopping, because a mobile browser may not let a page in
  // the background start it again. A retried sentence reopens the stream.
  private handleEnded = () => {
    // A seek or replay since the event was queued has overtaken it.
    if (!this.isCurrent() || !this.element!.ended) return;

    this.starved = true;
    const next = this.appendedEnd();
    this.position = next;
    // Resuming an element that has ended would rewind it to the start, so it
    // seeks to the next sentence explicitly once that is appended.
    this.target = next;

    if (this.window.clip(next)?.status === "failed") {
      this.fail();
    } else if (next >= this.window.length) {
      this.playback = "ranDry";
      this.update({ activeIndex: undefined, buffering: false });
    } else {
      this.update({ buffering: true });
    }
  };

  /** Ends the stream when nothing more can be appended for now. */
  private endIfComplete() {
    const stream = this.stream;
    if (
      !stream?.buffer ||
      stream.broken ||
      stream.appending !== undefined ||
      stream.buffer.updating ||
      stream.source.readyState !== "open"
    ) {
      return;
    }
    const next = this.appendedEnd();
    if (
      (this.finished && next >= this.window.length) ||
      this.window.clip(next)?.status === "failed"
    ) {
      try {
        stream.source.endOfStream();
      } catch {
        // Ending is only a signal; playback carries on without it.
      }
    }
  }

  // The element can be paused and played from outside the page, such as the
  // media notification Android shows while it plays. Checking the element's
  // own state skips an event that a later call has already overtaken.
  private handlePause = () => {
    if (
      this.isCurrent() &&
      this.element!.paused &&
      // Reaching the end pauses the element too, which handleEnded handles.
      !this.element!.ended
    ) {
      this.paused = true;
    }
  };

  private handlePlay = () => {
    if (!this.playsStream() || this.element!.paused) return;

    // Playing an element that has ended starts it over, so the text
    // replays from its first sentence.
    if (this.playback === "ranDry") {
      this.playback = "playing";
      this.position = this.stream!.base;
      this.target = undefined;
      this.starved = false;
      this.paused = false;
      this.update({ activeIndex: undefined, buffering: false });
      return;
    }

    // A failure holds the element until playFrom() starts over.
    if (this.snapshot.failed) {
      this.element!.pause();
      return;
    }

    this.paused = false;
  };

  // Audio the browser cannot decode stops playback like a failed request.
  private handleError = () => {
    if (this.isCurrent()) this.breakStream(this.stream!);
  };

  private breakStream(stream: Stream) {
    if (this.stream !== stream) return;
    stream.broken = true;
    // The clip being appended is the likely culprit, so it is fetched again.
    if (stream.appending !== undefined) {
      this.window.dropBefore(stream.appending + 1);
    }
    if (this.playback !== "idle") {
      this.playback = "playing";
      this.fail();
    }
  }

  private startElement() {
    this.audio()
      .play()
      .catch((error: unknown) => {
        // Autoplay is blocked until the reader interacts with the page, as on
        // a reload. Once something was heard, a block only pauses the element,
        // which can be played again from outside the page. An AbortError is
        // play() being interrupted by a newer src or a pause, which needs
        // nothing.
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          if (this.snapshot.heard) this.paused = true;
          else this.fail();
        }
      });
  }

  private fail() {
    this.element?.pause();
    this.paused = true;
    this.update({ buffering: false, failed: true });
  }

  private appendNext() {
    const stream = this.stream;
    if (
      !stream?.buffer ||
      stream.broken ||
      stream.appending !== undefined ||
      stream.buffer.updating
    ) {
      return;
    }

    const index = this.appendedEnd();
    const clip = this.window.clip(index);
    if (clip?.status !== "ready") return;

    let segments: Uint8Array[];
    try {
      segments = stream.segment(clip.data);
    } catch {
      this.window.fail(index);
      return;
    }

    stream.appending = index;
    stream.pending = segments;
    this.appendPending(stream);
  }

  private appendPending(stream: Stream) {
    const segment = stream.pending.shift();
    if (!segment) {
      this.completeAppend(stream);
      return;
    }
    try {
      stream.buffer!.appendBuffer(segment as Uint8Array<ArrayBuffer>);
    } catch {
      this.breakStream(stream);
    }
  }

  private handleUpdateEnd(stream: Stream) {
    if (this.stream !== stream || stream.broken) return;
    if (stream.appending !== undefined) this.appendPending(stream);
  }

  private completeAppend(stream: Stream) {
    const index = stream.appending!;
    stream.appending = undefined;
    this.window.dropBefore(index + 1);

    const ranges = stream.buffer!.buffered;
    const end = ranges.length > 0 ? ranges.end(ranges.length - 1) : 0;
    const start =
      stream.bounds.at(-1)?.end ?? (ranges.length > 0 ? ranges.start(0) : 0);
    stream.bounds.push({ start, end });

    if (this.target !== undefined && this.target < this.appendedEnd()) {
      const bound = stream.bounds[this.target - stream.base];
      this.position = this.target;
      this.target = undefined;
      this.audio().currentTime = bound.start;
    }

    // Whatever playback was waiting for is in the stream now, even if it stays
    // paused.
    if (this.starved && this.target === undefined) {
      this.starved = false;
      this.update({ buffering: false });
    }

    // Playback waiting for its first sentence, or one that reached the end of
    // the stream, is not running, so the sentence it waited for starts it.
    if (
      this.playback === "playing" &&
      this.target === undefined &&
      !this.paused &&
      this.element?.paused
    ) {
      this.startElement();
    }

    this.prefetch();
    this.appendNext();
    this.endIfComplete();
  }

  private prefetch() {
    if (this.playback !== "playing") return;

    this.window.fill(this.appendedEnd(), this.position);
  }

  private handleSettled = (index: number) => {
    if (this.window.clip(index)?.status === "ready") {
      this.appendNext();
    } else if (index === this.appendedEnd()) {
      if (this.playback === "playing" && this.starved) {
        // Playback is waiting for exactly this sentence, so a retry starts
        // there rather than replaying the one before.
        this.position = index;
        this.fail();
        return;
      }
      // Playback stops with an error once it reaches the end of the stream.
      this.endIfComplete();
    }

    this.prefetch();
  };
}
