// Speech spans roughly this range of levels. The scale is logarithmic, the way
// loudness is heard, so a quiet voice moves the disc as well as a loud one.
const QUIET_DB = -50;
const LOUD_DB = -10;

/** How loud `samples` are, from 0 for silence to 1 for loud speech. */
export const loudnessOf = (samples: Float32Array) => {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  const rms = Math.sqrt(sum / samples.length);
  if (rms === 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db - QUIET_DB) / (LOUD_DB - QUIET_DB)));
};

/**
 * Measures how loud the audio elements handed to `measure` play. A measured
 * element plays through `context` from then on, so it stays silent while the
 * context is suspended.
 */
export class PlaybackMeter {
  #context: AudioContext;
  #analyser: AnalyserNode;
  #samples: Float32Array<ArrayBuffer>;
  // An element can be routed through a context only once.
  #sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  #current: MediaElementAudioSourceNode | undefined;

  constructor(context: AudioContext) {
    this.#context = context;
    this.#analyser = context.createAnalyser();
    this.#analyser.fftSize = 1024;
    this.#analyser.connect(context.destination);
    this.#samples = new Float32Array(this.#analyser.fftSize);
  }

  /**
   * Measures `element` from now on, in place of the one before it, and says
   * whether it can. An element it cannot measure still plays on its own.
   */
  measure = (element: HTMLMediaElement) => {
    let source = this.#sources.get(element);
    if (!source) {
      try {
        source = this.#context.createMediaElementSource(element);
      } catch {
        return false;
      }
      this.#sources.set(element, source);
    }
    if (source !== this.#current) {
      this.#current?.disconnect();
      source.connect(this.#analyser);
      this.#current = source;
    }
    return true;
  };

  /** How loud the measured element is playing right now, from 0 to 1. */
  read = () => {
    this.#analyser.getFloatTimeDomainData(this.#samples);
    return loudnessOf(this.#samples);
  };

  /** Stops measuring; a measured element no longer reaches the speakers. */
  close() {
    this.#current?.disconnect();
    this.#current = undefined;
    this.#analyser.disconnect();
  }
}
