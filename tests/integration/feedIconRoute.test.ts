import prisma from "@/lib/prismaClient";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFeed, createUser } from "../helpers/factories";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import { GET } from "@/app/feed/[feedId]/icon/route";
import { auth } from "@/lib/auth";

const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');

const request = (feedId: number | string) =>
  GET(new Request(`http://localhost/feed/${feedId}/icon`), {
    params: Promise.resolve({ feedId: String(feedId) }),
  });

const signIn = (userId: string) =>
  vi
    .mocked(auth.api.getSession)
    .mockResolvedValue({ user: { id: userId } } as never);

let userId: string;
let feedId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
  const feed = await createFeed({ userId });
  await prisma.feed.update({
    where: { id: feed.id },
    data: {
      iconCheckedAt: new Date(),
      icon: { create: { data: SVG, type: "image/svg+xml" } },
    },
  });
  feedId = feed.id;
});

describe("GET /feed/[feedId]/icon", () => {
  it("serves the owner's feed icon so that it cannot run as a document", async () => {
    signIn(userId);

    const response = await request(feedId);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "sandbox",
    );
    expect(response.headers.get("Cache-Control")).toMatch(/^private/);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(SVG);
  });

  it("returns 401 without a session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null as never);

    expect((await request(feedId)).status).toBe(401);
  });

  it("returns 404 for another reader's feed", async () => {
    signIn((await createUser()).id);

    expect((await request(feedId)).status).toBe(404);
  });

  it("returns 404 for a feed without an icon or an invalid id", async () => {
    signIn(userId);
    const bare = await createFeed({ userId });

    expect((await request(bare.id)).status).toBe(404);
    expect((await request("abc")).status).toBe(404);
  });
});
