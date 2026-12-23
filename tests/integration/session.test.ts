import { beforeEach, describe, expect, it, vi } from "vitest";
import { serverRendered } from "../helpers/serverComponents";

// React's cache() only memoizes inside a server render, which these tests run
// outside of. This stand-in memoizes for the length of one test, which plays
// the part of one render.
const renderCaches = vi.hoisted(() => new Set<Map<string, unknown>>());

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <A extends unknown[], R>(fn: (...args: A) => R) => {
    const store = new Map<string, R>();
    renderCaches.add(store);
    return (...args: A) => {
      const key = JSON.stringify(args);
      if (!store.has(key)) {
        store.set(key, fn(...args));
      }
      return store.get(key) as R;
    };
  },
}));
vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import { refreshFeeds } from "@/app/feed/actions";
import HistoryPage from "@/app/feed/history/page";
import { auth } from "@/lib/auth";
import { getSession, getUserId } from "@/lib/repository/userRepository";
import { redirect } from "next/navigation";

class Redirected extends Error {}

beforeEach(() => {
  renderCaches.forEach((store) => store.clear());
  vi.mocked(auth.api.getSession).mockResolvedValue(null);
  // Like the real redirect, halt whatever called it.
  vi.mocked(redirect).mockImplementation(() => {
    throw new Redirected();
  });
});

describe("session", () => {
  it("looks the session up once however often a render asks", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "reader" },
    } as never);

    await Promise.all([getSession(), getUserId(), getUserId()]);
    await getSession();

    expect(await getUserId()).toBe("reader");
    expect(auth.api.getSession).toHaveBeenCalledTimes(1);
  });

  it("gives null to code that allows a signed-out reader", async () => {
    expect(await getSession()).toBeNull();
  });

  it("sends a page whose session has ended to sign in", async () => {
    await expect(
      HistoryPage({ searchParams: Promise.resolve({}) }).then(serverRendered),
    ).rejects.toBeInstanceOf(Redirected);

    expect(redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("sends a server action whose session has ended to sign in", async () => {
    await expect(refreshFeeds()).rejects.toBeInstanceOf(Redirected);

    expect(redirect).toHaveBeenCalledWith("/sign-in");
  });
});
