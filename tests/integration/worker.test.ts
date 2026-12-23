import { JobKind } from "@/generated/prisma/client";
import { notifyUser } from "@/lib/events/userEvents";
import { MAX_ATTEMPTS } from "@/lib/jobs/config";
import type { JobHandler } from "@/lib/jobs/handlers";
import { enqueue } from "@/lib/jobs/jobRepository";
import { createWorker, setGlobalWorker, wakeWorker } from "@/lib/jobs/worker";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/events/userEvents", () => ({
  notifyUser: vi.fn(),
}));

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const idle = { pollIntervalMs: 60 * 60_000 };

/** The same handler for every job kind. */
const forEveryKind = (handler: JobHandler) =>
  Object.fromEntries(
    Object.values(JobKind).map((kind) => [kind, handler]),
  ) as Record<JobKind, JobHandler>;
let worker: ReturnType<typeof createWorker> | undefined;

afterEach(() => {
  worker?.stop();
  worker = undefined;
  setGlobalWorker(undefined);
});

describe("worker", () => {
  it("runs a due job, deletes it, and notifies the owner", async () => {
    const handler = vi.fn(async () => "user-1");
    worker = createWorker(forEveryKind(handler), idle);
    await enqueue("REFRESH_FEED", 1);

    await worker.start();

    await vi.waitFor(async () => {
      expect(await prisma.job.count()).toBe(0);
    });
    expect(handler).toHaveBeenCalledWith(1, { isLastAttempt: false });
    expect(notifyUser).toHaveBeenCalledWith("user-1");
  });

  it("logs memory usage when a job finishes", async () => {
    const debug = vi.spyOn(logger, "debug");
    const handler = vi.fn(async () => "user-1");
    worker = createWorker(forEveryKind(handler), idle);
    await enqueue("PROCESS_ARTICLE", 7);

    await worker.start();

    await vi.waitFor(() => {
      expect(debug).toHaveBeenCalledWith(
        expect.objectContaining({
          job: expect.objectContaining({
            kind: "PROCESS_ARTICLE",
            targetId: 7,
          }),
          inFlight: { REFRESH_FEED: 0, PROCESS_ARTICLE: 1, FETCH_FEED_ICON: 0 },
          memory: {
            before: expect.objectContaining({ heapUsed: expect.any(Number) }),
            after: expect.objectContaining({ heapLimit: expect.any(Number) }),
          },
        }),
        "Job finished.",
      );
    });
    debug.mockRestore();
  });

  it("does not notify when the handler reports no owner", async () => {
    const handler = vi.fn(async () => null);
    worker = createWorker(forEveryKind(handler), idle);
    await enqueue("REFRESH_FEED", 1);

    await worker.start();

    await vi.waitFor(async () => {
      expect(await prisma.job.count()).toBe(0);
    });
    expect(notifyUser).not.toHaveBeenCalled();
  });

  it("caps concurrency per kind and drains the rest afterwards", async () => {
    const gate = deferred();
    let started = 0;
    const handler = vi.fn(async () => {
      started += 1;
      await gate.promise;
      return "user-1";
    });
    worker = createWorker(forEveryKind(handler), {
      ...idle,
      concurrency: {
        REFRESH_FEED: 1,
        PROCESS_ARTICLE: 2,
        FETCH_FEED_ICON: 1,
      },
    });
    for (const id of [1, 2, 3]) {
      await enqueue("PROCESS_ARTICLE", id);
    }

    await worker.start();
    await vi.waitFor(() => expect(started).toBe(2));
    await worker.tick();
    expect(started).toBe(2);

    gate.resolve();

    await vi.waitFor(async () => {
      expect(await prisma.job.count()).toBe(0);
    });
    expect(started).toBe(3);
  });

  it("retries a failing job with backoff", async () => {
    const handler = vi.fn(async () => {
      throw new Error("boom");
    });
    worker = createWorker(forEveryKind(handler), idle);
    await enqueue("REFRESH_FEED", 1);

    await worker.start();

    await vi.waitFor(async () => {
      const [job] = await prisma.job.findMany();
      expect(job.status).toBe("PENDING");
      expect(job.attempts).toBe(1);
      expect(job.lastError).toBe("boom");
    });
    expect(handler).toHaveBeenCalledOnce();
  });

  it("tells the handler when a job is on its last attempt", async () => {
    const handler = vi.fn(async () => {
      throw new Error("boom");
    });
    worker = createWorker(forEveryKind(handler), idle);
    await prisma.job.create({
      data: {
        kind: "PROCESS_ARTICLE",
        targetId: 1,
        attempts: MAX_ATTEMPTS - 1,
      },
    });

    await worker.start();

    await vi.waitFor(async () => {
      const [job] = await prisma.job.findMany();
      expect(job.status).toBe("FAILED");
    });
    expect(handler).toHaveBeenCalledExactlyOnceWith(1, { isLastAttempt: true });
  });

  it("backs off a job left running by a previous process", async () => {
    const handler = vi.fn(async () => "user-1");
    worker = createWorker(forEveryKind(handler), idle);
    await prisma.job.create({
      data: { kind: "REFRESH_FEED", targetId: 1, status: "RUNNING" },
    });

    await worker.start();
    await worker.tick();

    const [job] = await prisma.job.findMany();
    expect(job.status).toBe("PENDING");
    expect(job.attempts).toBe(1);
    expect(handler).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { count: 1 },
      "Requeued jobs left running by a previous process.",
    );
  });

  it("gives up on a job that keeps stopping the process", async () => {
    const handler = vi.fn(async () => "user-1");
    worker = createWorker(forEveryKind(handler), idle);
    await prisma.job.create({
      data: {
        kind: "PROCESS_ARTICLE",
        targetId: 1,
        status: "RUNNING",
        attempts: MAX_ATTEMPTS - 1,
      },
    });

    await worker.start();
    await worker.tick();

    const [job] = await prisma.job.findMany();
    expect(job.status).toBe("FAILED");
    expect(handler).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      { count: 1 },
      "Gave up on jobs left running by a previous process.",
    );
  });

  it("runs a job enqueued after start when woken", async () => {
    const handler = vi.fn(async () => "user-1");
    worker = createWorker(forEveryKind(handler), idle);
    await worker.start();
    setGlobalWorker(worker);

    await enqueue("REFRESH_FEED", 1);
    wakeWorker();

    await vi.waitFor(async () => {
      expect(await prisma.job.count()).toBe(0);
    });
  });

  it("ignores wake when no worker is registered", () => {
    setGlobalWorker(undefined);
    expect(() => wakeWorker()).not.toThrow();
  });

  it("does nothing unless started", async () => {
    const handler = vi.fn(async () => "user-1");
    worker = createWorker(forEveryKind(handler), idle);

    await enqueue("REFRESH_FEED", 1);
    worker.wake();
    await worker.tick();

    expect(handler).not.toHaveBeenCalled();
    expect(await prisma.job.count()).toBe(1);
  });
});
