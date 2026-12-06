import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));

import { auth } from "@/lib/auth";
import { safeCallbackURL } from "@/lib/safe-callback-url";
import { config, proxy } from "@/proxy";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";

const cookie = "better-auth.session_token=abc";

const redirectFor = async (url: string, headers: HeadersInit = {}) => {
  const response = await proxy(new NextRequest(url, { headers }));
  return response.headers.get("location");
};

const callbackURLOf = (location: string | null) => {
  expect(location).not.toBeNull();
  const target = new URL(location!);
  expect(target.pathname).toBe("/sign-in");
  return safeCallbackURL(target.searchParams.get("callbackURL") ?? undefined);
};

beforeEach(() => {
  vi.mocked(auth.api.getSession).mockResolvedValue(null);
});

describe("proxy", () => {
  it("sends a reader without a session to sign in, returning to the page they asked for", async () => {
    const location = await redirectFor(
      "http://localhost:3000/feed/7/article/42?unread=1",
    );

    expect(callbackURLOf(location)).toBe("/feed/7/article/42?unread=1");
  });

  it("sends a reader whose session has ended to sign in, though the cookie remains", async () => {
    const location = await redirectFor(
      "http://localhost:3000/feed/history?page=2",
      { cookie },
    );

    expect(callbackURLOf(location)).toBe("/feed/history?page=2");
    const [context] = vi.mocked(auth.api.getSession).mock.calls[0];
    expect(new Headers(context?.headers).get("cookie")).toBe(cookie);
  });

  it("lets a request with a valid session through", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "reader" },
    } as never);

    const location = await redirectFor("http://localhost:3000/feed", {
      cookie,
    });

    expect(location).toBeNull();
  });

  it("sends a reader without a session on an admin page to sign in", async () => {
    const location = await redirectFor(
      "http://localhost:3000/admin/user-management",
      { cookie },
    );

    expect(callbackURLOf(location)).toBe("/admin/user-management");
  });

  it.each(["/admin", "/admin/user-management", "/feed", "/settings", "/chat"])(
    "runs on %s",
    (path) => {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          url: `http://localhost:3000${path}`,
        }),
      ).toBe(true);
    },
  );

  it.each(["/", "/sign-in", "/api/chat"])("does not run on %s", (path) => {
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: `http://localhost:3000${path}`,
      }),
    ).toBe(false);
  });
});
