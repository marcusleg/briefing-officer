import { expect, it, vi } from "vitest";

vi.mock("@/lib/repository/healthRepository", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/repository/healthRepository")>();
  return { checkDatabase: vi.fn(actual.checkDatabase) };
});

import { GET } from "@/app/api/health/liveness/route";
import { checkDatabase } from "@/lib/repository/healthRepository";

it("returns 200 while the database answers", async () => {
  expect((await GET()).status).toBe(200);
});

it("returns 503 when the database does not answer", async () => {
  vi.mocked(checkDatabase).mockRejectedValueOnce(new Error("unreachable"));

  expect((await GET()).status).toBe(503);
});
