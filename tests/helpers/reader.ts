import { getSession } from "@/lib/repository/userRepository";
import { vi } from "vitest";

// A test that uses these replaces the session lookup in its own file, where
// Vitest hoists the call above the imports:
//
//   vi.mock("@/lib/repository/userRepository", () => ({ getSession: vi.fn() }));

/** Makes requests come from the reader with this id. */
export const signIn = (userId: string) =>
  vi.mocked(getSession).mockResolvedValue({ user: { id: userId } } as never);

/** Makes requests come from a signed-out reader. */
export const signOut = () => vi.mocked(getSession).mockResolvedValue(null);
