import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "generated" ? [] : sourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** Files whose first statement is the `"use server"` directive. */
const serverActionModules = () =>
  sourceFiles(join(root, "src"))
    .filter((path) => /^\s*["']use server["']/.test(readFileSync(path, "utf8")))
    .map((path) => relative(root, path));

/** Data modules still exported as server actions until they are converted. */
const notYetConverted = [
  "src/lib/ai/services/filterSuggestionService.ts",
  "src/lib/repository/feedRepository.ts",
  "src/lib/repository/opmlRepository.ts",
];

describe("server actions", () => {
  // Every export of a "use server" module is an endpoint a browser can call
  // with any argument. Only modules of thin actions, which resolve the
  // signed-in reader and forward, may carry the directive; a page, component
  // or data module must not.
  it("are only declared in actions modules", () => {
    const misplaced = serverActionModules().filter(
      (path) =>
        !/(^|[/-])actions\.ts$/.test(path) && !notYetConverted.includes(path),
    );

    expect(misplaced).toEqual([]);
  });
});
