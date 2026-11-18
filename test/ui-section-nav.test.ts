import { describe, expect, test } from "bun:test";
import { BINDINGS, helpSections, KeySequencer } from "../src/ui/lib/keys.ts";
import { currentSection, SLACK, stepSection, tailSpace } from "../src/ui/lib/section-nav.ts";

// Sections' tops in viewport px, with the reading line at 100.
const LINE = 100;

describe("currentSection", () => {
  test("is the last section whose top has reached the reading line", () => {
    expect(currentSection([-500, -40, 300], LINE)).toBe(1);
    expect(currentSection([-500, LINE + SLACK, 300], LINE)).toBe(1);
  });

  test("is the first section while none has reached it, and -1 with none", () => {
    expect(currentSection([250, 600], LINE)).toBe(0);
    expect(currentSection([], LINE)).toBe(-1);
  });

  test("at the end of the scroll, is the last section whose top is on screen", () => {
    expect(currentSection([-500, 400, 600], LINE, true, 800)).toBe(2);
    expect(currentSection([-500, 400, 900], LINE, true, 800)).toBe(1);
    // Never earlier than the normal rule.
    expect(currentSection([-500, -300, 900], LINE, true, 800)).toBe(1);
  });

  test("is not moved to a later section off screen when not at the end", () => {
    expect(currentSection([-500, 400, 600], LINE, false, 800)).toBe(0);
  });
});

describe("tailSpace", () => {
  test("is what the last section lacks to reach the line, never negative", () => {
    expect(tailSpace(600, 250)).toBe(350);
    expect(tailSpace(600, 700)).toBe(0);
  });
});

describe("stepSection", () => {
  test("forward goes to the first section below the line, skipping one that is already at it", () => {
    expect(stepSection([LINE + 4, 500, 900], LINE, 1)).toBe(1);
    expect(stepSection([-300, 500, 900], LINE, 1)).toBe(1);
    expect(stepSection([-300, -100], LINE, 1)).toBe(-1);
  });

  test("back goes to the start of the section being read, then the one before", () => {
    expect(stepSection([-900, -300, 500], LINE, -1)).toBe(1);
    expect(stepSection([-900, LINE, 500], LINE, -1)).toBe(0);
    expect(stepSection([LINE, 500], LINE, -1)).toBe(-1);
  });

  test("steps from the section the last jump went to", () => {
    expect(stepSection([-900, 300, 500], LINE, 1, 1)).toBe(2);
    expect(stepSection([-900, 300, 500], LINE, -1, 2)).toBe(1);
    expect(stepSection([-900, 300, 500], LINE, 1, 2)).toBe(-1);
  });
});

describe("section keys", () => {
  test("] and [ jump between sections in the bead modal only", () => {
    const feed = (key: string, scope: "board" | "modal") => new KeySequencer(BINDINGS).feed(key, scope, 0);
    expect(feed("]", "modal")).toMatchObject({ command: "modal.nextSection" });
    expect(feed("[", "modal")).toMatchObject({ command: "modal.prevSection" });
    expect(feed("]", "board")).toEqual({ kind: "none" });
  });

  test("the bead help lists them", () => {
    const rows = helpSections("modal").here.find(([g]) => g === "Bead modal")?.[1] ?? [];
    expect(rows.find((r) => r.command === "modal.nextSection")?.seqs).toEqual(["]"]);
    expect(rows.find((r) => r.command === "modal.prevSection")?.seqs).toEqual(["["]);
  });
});
