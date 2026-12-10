import { describe, expect, it, vi } from "vitest";
import { elements } from "../helpers/elements";

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn().mockResolvedValue({
        user: { id: "reader", name: "Reader", email: "reader@example.org" },
        session: { id: "session" },
      }),
      listUserAccounts: vi.fn().mockResolvedValue([]),
      listSessions: vi.fn().mockResolvedValue([]),
    },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn().mockResolvedValue(undefined),
}));

import SettingsPage from "@/app/settings/page";
import TopNavigation from "@/components/navigation/top-navigation";

describe("settings page", () => {
  // The top bar holds the only button that opens the menu on phones.
  it("shows the top bar", async () => {
    const page = await SettingsPage({ searchParams: Promise.resolve({}) });

    expect(elements(page).map(({ type }) => type)).toContain(TopNavigation);
  });
});
