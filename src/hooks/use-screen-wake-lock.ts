import { useEffect } from "react";

/**
 * Keeps the screen on while the calling component is mounted, where the
 * browser supports it. The browser releases the lock whenever the page is
 * hidden, so it is taken again each time the page becomes visible.
 */
export function useScreenWakeLock() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;

    let released = false;
    let sentinel: WakeLockSentinel | undefined;

    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (released) {
          void lock.release();
        } else {
          sentinel = lock;
        }
      } catch {
        // Refused, such as in battery saver mode: the screen may lock.
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", acquire);

    return () => {
      released = true;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => {});
    };
  }, []);
}
