import { describe, expect, test } from "bun:test";
import { findMatches, isSearchable, locate, stepMatch } from "../src/ui/lib/find.ts";
import { BINDINGS, helpSections, KeySequencer, MOD } from "../src/ui/lib/keys.ts";

describe("findMatches", () => {
  test("finds every match, ignoring case", () => {
    expect(findMatches("Find the find bar. FIND!", "find")).toEqual([
      [0, 4],
      [9, 13],
      [19, 23],
    ]);
  });

  test("treats the query as text, not a pattern", () => {
    expect(findMatches("a.b axb (c) [d]", "a.b")).toEqual([[0, 3]]);
    expect(findMatches("a.b axb (c) [d]", "(c)")).toEqual([[8, 11]]);
    expect(findMatches("a.b axb (c) [d]", "[d]")).toEqual([[12, 15]]);
  });

  test("an empty or blank query finds nothing", () => {
    expect(findMatches("some text", "")).toEqual([]);
    expect(findMatches("some  text", "  ")).toEqual([]);
    expect(isSearchable(" x ")).toBe(true);
  });

  test("never matches across the separator between blocks", () => {
    expect(findMatches("end\nstart", "endstart")).toEqual([]);
  });
});

describe("locate", () => {
  // "ab" + "\n" + "cde": segments at 0 (length 2) and 3 (length 3).
  const segments = [
    { start: 0, length: 2 },
    { start: 3, length: 3 },
  ];

  test("a start offset belongs to the segment it begins", () => {
    expect(locate(segments, 0, "start")).toEqual({ index: 0, offset: 0 });
    expect(locate(segments, 3, "start")).toEqual({ index: 1, offset: 0 });
    expect(locate(segments, 5, "start")).toEqual({ index: 1, offset: 2 });
  });

  test("an end offset belongs to the segment it closes", () => {
    expect(locate(segments, 2, "end")).toEqual({ index: 0, offset: 2 });
    expect(locate(segments, 6, "end")).toEqual({ index: 1, offset: 3 });
  });

  test("an offset on a separator or past the end has no place", () => {
    expect(locate(segments, 2, "start")).toBeNull();
    expect(locate(segments, 6, "start")).toBeNull();
    expect(locate(segments, 3, "end")).toBeNull();
  });
});

describe("stepMatch", () => {
  test("steps forward and back, wrapping at the ends", () => {
    expect(stepMatch(0, 3, 1)).toBe(1);
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
    expect(stepMatch(1, 3, -1)).toBe(0);
  });

  test("stays at 0 with no matches", () => {
    expect(stepMatch(0, 0, 1)).toBe(0);
    expect(stepMatch(0, 0, -1)).toBe(0);
  });
});

describe("find keys", () => {
  const feed = (key: string, scope: "board" | "modal") => new KeySequencer(BINDINGS).feed(key, scope, 0);

  test("Cmd+F (Ctrl+F off macOS) opens find in the modal and does nothing on the board", () => {
    expect(feed(`${MOD}f`, "modal")).toMatchObject({ command: "find.open" });
    expect(feed(`${MOD}f`, "board")).toEqual({ kind: "none" });
  });

  test("Cmd+G and Cmd+Shift+G step through matches in the modal", () => {
    expect(feed(`${MOD}g`, "modal")).toMatchObject({ command: "find.next" });
    expect(feed(`${MOD}G`, "modal")).toMatchObject({ command: "find.prev" });
  });

  test("the help dialog lists them for the bead modal", () => {
    const rows = helpSections("modal").here.flatMap(([, r]) => r);
    for (const command of ["find.open", "find.next", "find.prev"])
      expect(rows.map((r) => r.command)).toContain(command);
  });
});
