import { SpeechRequestWindow } from "@/lib/speech-request-window";
import { describe, expect, it, vi } from "vitest";

/** Lets a settled request reach the window. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A window over sentences named "0", "1", and so on. Each request stays
 * pending until the test answers it. Aborting one does not reject it, like a
 * response that was already in hand.
 */
const createWindow = (sentenceCount: number) => {
  const requests: {
    sentence: string;
    signal: AbortSignal;
    settled: boolean;
    respond: (data: string) => Promise<unknown>;
    fail: () => Promise<unknown>;
  }[] = [];
  const onSettled = vi.fn();

  const window = new SpeechRequestWindow<string>(
    (sentence, signal) =>
      new Promise((resolve, reject) => {
        const request = {
          sentence,
          signal,
          settled: false,
          respond: (data: string) => {
            request.settled = true;
            resolve(data);
            return flush();
          },
          fail: () => {
            request.settled = true;
            reject(new Error("The service failed"));
            return flush();
          },
        };
        requests.push(request);
      }),
    onSettled,
  );
  for (let index = 0; index < sentenceCount; index++) {
    window.add(String(index));
  }

  return {
    window,
    requests,
    onSettled,
    /** Every sentence requested, in order. */
    requested: () => requests.map((request) => request.sentence),
    /** The sentences whose requests are neither answered nor dropped. */
    inFlight: () =>
      requests
        .filter((request) => !request.settled && !request.signal.aborted)
        .map((request) => request.sentence),
  };
};

describe("SpeechRequestWindow", () => {
  it("requests nothing until it is filled", () => {
    const { requested, window } = createWindow(3);

    expect(window.length).toBe(3);
    expect(requested()).toEqual([]);
  });

  it("keeps two requests in flight and looks two sentences ahead", async () => {
    const { requested, requests, window } = createWindow(5);

    window.fill(0);
    expect(requested()).toEqual(["0", "1"]);

    await requests[0].respond("zero");
    window.fill(0);
    expect(requested()).toEqual(["0", "1", "2"]);

    await requests[1].respond("one");
    window.fill(0);
    expect(requested()).toEqual(["0", "1", "2"]);

    window.fill(1);
    expect(requested()).toEqual(["0", "1", "2", "3"]);
  });

  it("requests a sentence added after the window was filled", () => {
    const { requested, window } = createWindow(1);
    window.fill(0);
    expect(requested()).toEqual(["0"]);

    window.add("1");
    window.fill(0);

    expect(requested()).toEqual(["0", "1"]);
  });

  it("looks ahead from the playing sentence when a later one is needed next", async () => {
    const { requested, requests, window } = createWindow(6);

    window.fill(2, 1);
    expect(requested()).toEqual(["2", "3"]);

    await requests[0].respond("two");
    window.fill(2, 1);
    expect(requested()).toEqual(["2", "3"]);
  });

  it("requests nothing when the sentence needed next is past the look-ahead", () => {
    const { requested, window } = createWindow(6);

    window.fill(3, 0);

    expect(requested()).toEqual([]);
  });

  it("holds a clip once its request has settled", async () => {
    const { onSettled, requests, window } = createWindow(2);
    window.fill(0);
    expect(window.clip(0)).toBeUndefined();

    await requests[0].respond("zero");
    await requests[1].fail();

    expect(window.clip(0)).toEqual({ status: "ready", data: "zero" });
    expect(window.clip(1)).toEqual({ status: "failed" });
    expect(onSettled.mock.calls).toEqual([[0], [1]]);
  });

  it("requests a failed sentence again only after a restart", async () => {
    const { requested, requests, window } = createWindow(2);
    window.fill(0);
    await requests[0].fail();
    await requests[1].fail();

    window.fill(0);
    expect(requested()).toEqual(["0", "1"]);

    window.restart(0);
    window.fill(0);
    expect(requested()).toEqual(["0", "1", "0", "1"]);
  });

  it("drops the farthest request for the sentence needed next", async () => {
    const { inFlight, requests, window } = createWindow(3);
    window.fill(0);
    await requests[0].fail();
    window.fill(0);
    expect(inFlight()).toEqual(["1", "2"]);

    window.restart(0);
    window.fill(0);

    expect(inFlight()).toEqual(["1", "0"]);
  });

  it("drops the requests outside the window on a restart", () => {
    const ahead = createWindow(6);
    ahead.window.fill(0);
    ahead.window.restart(4);
    ahead.window.fill(4);
    expect(ahead.inFlight()).toEqual(["4", "5"]);

    const back = createWindow(6);
    back.window.fill(4);
    back.window.restart(0);
    back.window.fill(0);
    expect(back.inFlight()).toEqual(["0", "1"]);
  });

  it("keeps the requests from the sentence needed next on, and ready clips, on a restart", async () => {
    const { inFlight, requests, window } = createWindow(6);
    window.fill(0);
    await requests[0].respond("zero");
    window.fill(0);
    expect(inFlight()).toEqual(["1", "2"]);

    window.restart(1, 4);

    expect(inFlight()).toEqual(["1", "2"]);
    expect(window.clip(0)).toEqual({ status: "ready", data: "zero" });
  });

  it("ignores the answer to a dropped request", async () => {
    const { onSettled, requests, window } = createWindow(1);
    window.fill(0);
    window.clear();
    window.fill(0);

    await requests[0].respond("stale");
    expect(window.clip(0)).toBeUndefined();
    expect(onSettled).not.toHaveBeenCalled();

    await requests[1].respond("fresh");
    expect(window.clip(0)).toEqual({ status: "ready", data: "fresh" });
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it("reports a clip marked as failed like a failed request", async () => {
    const { onSettled, requests, window } = createWindow(1);
    window.fill(0);
    await requests[0].respond("zero");
    onSettled.mockClear();

    window.fail(0);

    expect(window.clip(0)).toEqual({ status: "failed" });
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("drops the requests and clips before a sentence", async () => {
    const { inFlight, requests, window } = createWindow(3);
    window.fill(0);
    await requests[0].respond("zero");
    window.fill(0);
    expect(inFlight()).toEqual(["1", "2"]);

    window.dropBefore(2);

    expect(window.clip(0)).toBeUndefined();
    expect(inFlight()).toEqual(["2"]);
  });

  it("drops everything but the sentences when cleared", async () => {
    const { inFlight, requests, window } = createWindow(2);
    window.fill(0);
    await requests[0].respond("zero");

    window.clear();

    expect(window.clip(0)).toBeUndefined();
    expect(inFlight()).toEqual([]);
    expect(window.length).toBe(2);
  });
});
