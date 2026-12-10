import { beforeEach, describe, expect, it, vi } from "vitest";
import { elements } from "../helpers/elements";
import { createFeed, createUser } from "../helpers/factories";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import NoFeedsMessage from "@/app/feed/no-feeds-message";
import MyFeeds from "@/app/feed/page";
import TopNavigation from "@/components/navigation/top-navigation";
import { auth } from "@/lib/auth";

let userId: string;

beforeEach(async () => {
  userId = (await createUser()).id;
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: userId },
  } as never);
});

// The top bar holds the only button that opens the menu on phones.
describe("feeds page", () => {
  it("shows the top bar to a reader without feeds", async () => {
    const types = elements(await MyFeeds()).map(({ type }) => type);

    expect(types).toContain(NoFeedsMessage);
    expect(types).toContain(TopNavigation);
  });

  it("shows the top bar to a reader with feeds", async () => {
    await createFeed({ userId });

    const types = elements(await MyFeeds()).map(({ type }) => type);

    expect(types).not.toContain(NoFeedsMessage);
    expect(types).toContain(TopNavigation);
  });
});
