import { isInInbox } from "@/lib/article";
import { describe, expect, it } from "vitest";

describe("isInInbox", () => {
  it.each([
    ["UNREAD", true],
    ["READ_LATER", true],
    ["DISMISSED", false],
    ["FILTERED", false],
  ] as const)("for status %s, returns %s", (status, expected) => {
    expect(isInInbox(status)).toBe(expected);
  });
});
