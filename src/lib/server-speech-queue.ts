/**
 * Plays text sentence by sentence through a TTS service behind
 * /api/speech.
 *
 * Sentences arrive one at a time while the text is still arriving.
 * Each is synthesized separately and the clips play back to back through one
 * <audio> element, so reading starts after one round trip rather than
 * after the whole text. `SpeechRequestWindow` requests them ahead of the voice.
 *
 * Every clip ends the element's playback before the next one starts, and
 * mobile browsers can suspend a page in the background at that moment, so
 * `StreamSpeechQueue` is used wherever Media Source Extensions can play MP3.
 * This queue covers the browsers that cannot.
 *
 * Framework-free on purpose: fetching, playback and ending call each other,
 * which a class expresses directly. `useServerSpeech` binds it to React.
 */

import {
  type AudioElementListener,
  INITIAL_SERVER_SPEECH_SNAPSHOT,
  requestSpeech,
  type ServerSpeechSnapshot,
  type SpeechQueue,
  type SpeechSubject,
} from "@/lib/speech-queue";
import { SpeechRequestWindow } from "@/lib/speech-request-window";

// "ranDry" means playback stopped because it reached the last retained
// sentence, so the next enqueue() resumes it.
type Playback = "idle" | "playing" | "ranDry";

export class ServerSpeechQueue implements SpeechQueue {
  private readonly window: SpeechRequestWindow<Blob>;
  // The object URL of every clip that has played, kept for a replay.
  private urls = new Map<number, string>();
  // The sentence playing, or the one playback is waiting for.
  private position = 0;
  private playback: Playback = "idle";
  // Set once the whole text has been enqueued.
  private finished = false;
  // True while the clip at `position` is still loading.
  private waiting = false;
  // Set when the browser blocks a clip after others were heard, which holds
  // back the ones after it.
  private blocked = false;
  // The object URL assigned to the element for `position`. Media events only
  // count while the element still plays it, so a late event from a clip that
  // has since been replaced or left behind is ignored.
  private elementUrl: string | undefined;
  private element: HTMLAudioElement | undefined;
  private snapshot = INITIAL_SERVER_SPEECH_SNAPSHOT;
  private listeners = new Set<() => void>();

  private readonly onAudioElement: AudioElementListener | undefined;

  constructor(subject: SpeechSubject, onAudioElement?: AudioElementListener) {
    this.window = new SpeechRequestWindow(
      async (sentence, signal) =>
        (await requestSpeech(subject, sentence, signal)).blob(),
      this.handleSettled,
    );
    this.onAudioElement = onAudioElement;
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
      this.playCurrent();
      return;
    }

    if (this.playback === "playing") {
      this.window.fill(this.position);
    }
  };

  finish = () => {
    this.finished = true;
    this.update();
  };

  playFrom = (index: number) => {
    this.element?.pause();

    this.window.restart(index);

    this.position = index;
    this.elementUrl = undefined;
    this.playback = "playing";
    this.blocked = false;
    this.update({ activeIndex: undefined, failed: false, heard: false });
    this.playCurrent();
  };

  dispose = () => {
    this.playback = "idle";
    this.waiting = false;
    this.elementUrl = undefined;
    this.element?.pause();

    this.window.clear();
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();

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
      element.addEventListener("ended", this.handleEnded);
      element.addEventListener("error", this.handleElementError);
      this.element = element;
      this.onAudioElement?.(element);
    }
    return this.element;
  }

  private isCurrentClip() {
    return (
      this.elementUrl !== undefined && this.element?.src === this.elementUrl
    );
  }

  private handlePlaying = () => {
    if (this.playback === "playing" && this.isCurrentClip()) {
      this.update({ activeIndex: this.position, heard: true });
    }
  };

  private handleEnded = () => {
    if (this.playback !== "playing" || !this.isCurrentClip()) return;
    this.elementUrl = undefined;
    this.position += 1;
    this.playCurrent();
  };

  // A clip the browser cannot decode stops playback like a failed request.
  private handleElementError = () => {
    if (this.playback === "playing" && this.isCurrentClip()) this.fail();
  };

  private playCurrent() {
    if (this.playback !== "playing") return;

    if (this.position >= this.window.length) {
      this.waiting = false;
      this.playback = "ranDry";
      this.update({ activeIndex: undefined, buffering: false });
      return;
    }

    this.window.fill(this.position);

    const clip = this.window.clip(this.position);
    if (clip?.status === "failed") {
      this.fail();
      return;
    }
    if (!clip) {
      this.waiting = true;
      this.update({ buffering: true });
      return;
    }

    this.waiting = false;
    this.update({ buffering: false });

    const element = this.audio();
    const url = this.urlOf(this.position, clip.data);
    element.src = url;
    this.elementUrl = url;

    if (!this.blocked) this.startElement();
  }

  private startElement() {
    this.audio()
      .play()
      .catch((error: unknown) => {
        // Autoplay is blocked until the reader interacts with the page, as on
        // a reload. An AbortError is play() being interrupted by a newer src or
        // a pause, which needs nothing. A source the browser cannot decode
        // rejects with NotSupportedError, which the element's error event
        // handles.
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          if (this.snapshot.heard) this.blocked = true;
          else this.fail();
        }
      });
  }

  private fail() {
    this.waiting = false;
    // Nothing the element still does counts until playFrom() starts over.
    this.elementUrl = undefined;
    this.update({ buffering: false, failed: true });
  }

  private urlOf(index: number, clip: Blob) {
    const url = this.urls.get(index) ?? URL.createObjectURL(clip);
    this.urls.set(index, url);
    return url;
  }

  private handleSettled = (index: number) => {
    if (this.waiting && index === this.position) {
      this.playCurrent();
    } else if (this.playback === "playing") {
      this.window.fill(this.position);
    }
  };
}
