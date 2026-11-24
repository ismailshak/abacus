import { describe, expect, test } from "bun:test";
import { settle, shouldSync, type FocusRule, type SyncState } from "../src/ui/lib/roving-focus.ts";

/** Stops in a list, remembered by index; a key that goes hands focus to the stop now at its old index. */
function listRule(stops: string[]): FocusRule<number> {
  return {
    locate: (key) => {
      const i = stops.indexOf(key);
      return i >= 0 ? i : null;
    },
    fallback: (key, last) =>
      key === null ? (stops[0] ?? null) : (stops[Math.min(last ?? 0, stops.length - 1)] ?? null),
  };
}

describe("settle", () => {
  test("a shown key stays, and where it is is remembered", () => {
    expect(settle("b", null, listRule(["a", "b", "c"]))).toEqual({ key: "b", last: 1 });
    expect(settle("b", 0, listRule(["b", "c"]))).toEqual({ key: "b", last: 0 });
  });

  test("a key that is no longer shown takes the fallback, from where it was last seen", () => {
    expect(settle("b", 1, listRule(["a", "c"]))).toEqual({ key: "c", last: 1 });
    expect(settle("c", 2, listRule(["a"]))).toEqual({ key: "a", last: 2 });
    expect(settle("c", 2, listRule([]))).toEqual({ key: null, last: 2 });
  });

  test("a null key asks the fallback too, without a lookup", () => {
    const rule = listRule(["a", "b"]);
    expect(settle(null, null, { ...rule, locate: () => 0 })).toEqual({ key: "a", last: null });
  });

  test("a fallback can leave the key as it is", () => {
    const keep: FocusRule = { locate: () => null, fallback: (key) => key };
    expect(settle("gone", null, keep)).toEqual({ key: "gone", last: null });
    expect(settle(null, null, keep)).toEqual({ key: null, last: null });
  });
});

describe("shouldSync", () => {
  const free: SyncState = { paused: false, force: false, follows: true };

  test("DOM focus follows while the view wants it, or when asked", () => {
    expect(shouldSync(free)).toBe(true);
    expect(shouldSync({ ...free, follows: false })).toBe(false);
    expect(shouldSync({ ...free, follows: false, force: true })).toBe(true);
  });

  test("a dialog or a drag holding focus wins, even when asked", () => {
    expect(shouldSync({ ...free, paused: true })).toBe(false);
    expect(shouldSync({ ...free, paused: true, force: true })).toBe(false);
  });
});
