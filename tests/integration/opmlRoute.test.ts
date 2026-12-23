import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/repository/userRepository", () => ({
  getSession: vi.fn(),
}));
vi.mock("@/lib/repository/opmlRepository", () => ({
  exportOpml: vi.fn(),
}));

import { GET } from "@/app/api/opml/route";
import { exportOpml } from "@/lib/repository/opmlRepository";
import { signIn, signOut } from "../helpers/reader";

describe("GET /api/opml", () => {
  it("returns 401 without a session and exports nothing", async () => {
    signOut();

    const response = await GET();

    expect(response.status).toBe(401);
    expect(response.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(await response.text()).toBe("Sign in to export your feeds.");
    expect(exportOpml).not.toHaveBeenCalled();
  });

  it("returns the OPML document as a download", async () => {
    signIn("user-1");
    vi.mocked(exportOpml).mockResolvedValue('<opml version="2.0"/>');

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/x-opml; charset=utf-8",
    );
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="briefing-officer.opml"',
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.text()).toBe('<opml version="2.0"/>');
    expect(exportOpml).toHaveBeenCalledWith("user-1");
  });
});
