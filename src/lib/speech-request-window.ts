/**
 * Requests the audio of sentences ahead of playback, for the queues that read
 * through /api/speech. `Data` is what a queue makes of a sentence's audio.
 *
 * The window reaches from the sentence the queue needs next to two sentences
 * past the one playing. At most two requests run at a time, which keeps a clip
 * ready ahead of the voice without flooding the service. The sentence needed
 * next is never held back by look-ahead: when both slots are taken, the
 * farthest request gives way to it.
 *
 * The window holds the sentences and their clips. It requests only when the
 * queue calls `fill()`, so a queue that is not playing requests nothing.
 */

const LOOK_AHEAD = 2;
const MAX_IN_FLIGHT = 2;

type SettledClip<Data> = { status: "ready"; data: Data } | { status: "failed" };

type Clip<Data> =
  { status: "loading"; controller: AbortController } | SettledClip<Data>;

export class SpeechRequestWindow<Data> {
  private readonly sentences: string[] = [];
  private readonly clips = new Map<number, Clip<Data>>();

  /**
   * `load` requests one sentence's audio. `onSettled` learns of each sentence
   * whose clip became ready or failed, but not of requests that were dropped.
   */
  constructor(
    private readonly load: (
      sentence: string,
      signal: AbortSignal,
    ) => Promise<Data>,
    private readonly onSettled: (index: number) => void,
  ) {}

  /** How many sentences have been added. */
  get length() {
    return this.sentences.length;
  }

  add(sentence: string) {
    this.sentences.push(sentence);
  }

  /** The sentence's clip, or undefined until its request has settled. */
  clip(index: number): SettledClip<Data> | undefined {
    const clip = this.clips.get(index);
    return clip?.status === "loading" ? undefined : clip;
  }

  /**
   * Requests what the window is missing, as far as the cap allows. `next` is
   * the sentence the queue needs next and `position` the one playing. In a
   * queue that takes clips in before they play, `next` is usually past
   * `position`, and before it after a jump ahead.
   */
  fill(next: number, position = next) {
    const last = Math.min(position + LOOK_AHEAD, this.sentences.length - 1);

    if (next <= last && !this.clips.has(next)) {
      if (this.loading().length >= MAX_IN_FLIGHT) this.dropFarthestRequest();
      this.request(next);
    }

    for (let index = next + 1; index <= last; index++) {
      if (this.loading().length >= MAX_IN_FLIGHT) return;
      if (!this.clips.has(index)) this.request(index);
    }
  }

  /**
   * Prepares for playback from another position: failed clips can be requested
   * again, and requests outside the window are dropped so they do not hold up
   * the ones inside it. Ready clips stay. Takes the same arguments as `fill()`,
   * which makes the requests.
   */
  restart(next: number, position = next) {
    for (const [index, clip] of this.clips) {
      const outside = index < next || index > position + LOOK_AHEAD;
      if (clip.status === "failed" || (clip.status === "loading" && outside)) {
        this.drop(index);
      }
    }
  }

  /**
   * Marks a clip that turned out to be unusable as failed, and calls
   * `onSettled` as for a failed request.
   */
  fail(index: number) {
    this.settle(index, { status: "failed" });
  }

  /** Drops every request and clip before `index`. */
  dropBefore(index: number) {
    for (const clipIndex of this.clips.keys()) {
      if (clipIndex < index) this.drop(clipIndex);
    }
  }

  /** Drops every request and clip. Sentences are kept. */
  clear() {
    for (const index of this.clips.keys()) this.drop(index);
  }

  private drop(index: number) {
    const clip = this.clips.get(index);
    if (clip?.status === "loading") clip.controller.abort();
    this.clips.delete(index);
  }

  /** The sentences whose requests are in flight. */
  private loading() {
    return [...this.clips]
      .filter(([, clip]) => clip.status === "loading")
      .map(([index]) => index);
  }

  private dropFarthestRequest() {
    this.drop(Math.max(...this.loading()));
  }

  private request(index: number) {
    const controller = new AbortController();
    const entry: Clip<Data> = { status: "loading", controller };
    this.clips.set(index, entry);

    // A dropped request no longer owns its slot, even when its response raced
    // the abort.
    const settle = (clip: SettledClip<Data>) => {
      if (this.clips.get(index) === entry) this.settle(index, clip);
    };

    this.load(this.sentences[index], controller.signal).then(
      (data) => settle({ status: "ready", data }),
      () => settle({ status: "failed" }),
    );
  }

  private settle(index: number, clip: SettledClip<Data>) {
    this.clips.set(index, clip);
    this.onSettled(index);
  }
}
