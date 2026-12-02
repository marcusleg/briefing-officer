import { PlaybackMeter } from "@/lib/loudness";
import { useCallback, useEffect, useRef } from "react";

/**
 * A `PlaybackMeter` on `context`, created when the first element is measured
 * and closed on unmount. `read` is 0 until then.
 */
export const usePlaybackMeter = (context: AudioContext) => {
  const meter = useRef<PlaybackMeter>(null);
  useEffect(
    () => () => {
      meter.current?.close();
      meter.current = null;
    },
    [context],
  );

  const measure = useCallback(
    (element: HTMLMediaElement) => {
      meter.current ??= new PlaybackMeter(context);
      return meter.current.measure(element);
    },
    [context],
  );
  const read = useCallback(() => meter.current?.read() ?? 0, []);

  return { measure, read };
};
