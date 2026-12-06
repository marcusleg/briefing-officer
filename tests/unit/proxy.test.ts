import { safeCallbackURL } from "@/lib/safe-callback-url";
import { proxy } from "@/proxy";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

const redirectFor = async (url: string) => {
  const response = await proxy(new NextRequest(url));
  return response.headers.get("location");
};

describe("proxy", () => {
  it("sends a reader without a session to sign in, returning to the page they asked for", async () => {
    const location = await redirectFor(
      "http://localhost:3000/feed/7/article/42?unread=1",
    );

    expect(location).not.toBeNull();
    const target = new URL(location!);
    expect(target.pathname).toBe("/sign-in");
    expect(
      safeCallbackURL(target.searchParams.get("callbackURL") ?? undefined),
    ).toBe("/feed/7/article/42?unread=1");
  });

  it("lets a request with a session cookie through", async () => {
    const request = new NextRequest("http://localhost:3000/feed", {
      headers: { cookie: "better-auth.session_token=abc" },
    });

    const response = await proxy(request);

    expect(response.headers.get("location")).toBeNull();
  });
});
