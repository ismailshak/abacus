import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "../src");
/** The only file allowed to use runtime-specific APIs. */
const ENTRY = "server/main.ts";

const FORBIDDEN: [string, RegExp][] = [
  ["Bun.* global", /\bBun\b/],
  ["bun: import", /["'`]bun:/],
  ["node: import", /["'`]node:/],
  [
    "bare Node builtin import",
    /(?:from|import|require\()\s*\(?\s*["'](?:fs|path|os|child_process|crypto|http|https|net|url|util|stream|buffer|events|process)(?:\/[\w/]+)?["']/,
  ],
  ["process global", /\bprocess\./],
  ["require()", /\brequire\(/],
];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe("portability guard", () => {
  const files = walk(SRC)
    .map((f) => relative(SRC, f))
    .filter((f) => /\.(ts|svelte|js)$/.test(f) && f !== ENTRY);

  test("scans a meaningful set of files", () => {
    expect(files.length).toBeGreaterThan(3);
    expect(files).toContain("server/app.ts");
  });

  test("the entry file exists", () => {
    expect(() => readFileSync(join(SRC, ENTRY))).not.toThrow();
  });

  test("no file other than the entry uses Bun, bun:, node: or Node globals", () => {
    const violations: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(SRC, f), "utf8");
      for (const [label, re] of FORBIDDEN) if (re.test(text)) violations.push(`src/${f}: ${label}`);
    }
    expect(violations).toEqual([]);
  });
});
