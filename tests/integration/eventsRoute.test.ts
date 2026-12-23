import { notifyUser } from "@/lib/events/userEvents";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/repository/userRepository", () => ({
  getSession: vi.fn(),
}));

import { GET } from "@/app/api/events/route";
import { signIn, signOut } from "../helpers/reader";

const readChunk = async (reader: ReadableStreamDefaultReader<Uint8Array>) => {
  const { value, done } = await reader.read();
  expect(done).toBe(false);
  return new TextDecoder().decode(value);
};

describe("GET /api/events", () => {
  it("rejects requests without a session", async () => {
    signOut();

    const response = await GET(new Request("http://localhost/api/events"));

    expect(response.status).toBe(401);
    expect(await response.text()).toBe("");
  });

  it("streams a change event for the signed-in user only", async () => {
    signIn("alice");
    const controller = new AbortController();
    const response = await GET(
      new Request("http://localhost/api/events", {
        signal: controller.signal,
      }),
    );

    expect(response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(response.headers.get("X-Accel-Buffering")).toBe("no");
    const reader = response.body!.getReader();
    expect(await readChunk(reader)).toBe(": connected\n\n");

    notifyUser("bob");
    notifyUser("alice");

    expect(await readChunk(reader)).toBe("data: changed\n\n");

    controller.abort();
    const { done } = await reader.read();
    expect(done).toBe(true);
  });
});
