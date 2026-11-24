import { describe, expect, test } from "bun:test";
import { listKey, step, type ListAction, type ListNav } from "../src/ui/lib/list-nav.ts";

const list = (count: number, more: Partial<ListNav> = {}): ListNav => ({ count, ...more });
const move = (to: number): ListAction => ({ kind: "move", to });
const choose = (index: number): ListAction => ({ kind: "choose", index });

describe("step", () => {
  test("stops at the ends of a list", () => {
    expect(step(list(3), 1, 1)).toBe(2);
    expect(step(list(3), 2, 1)).toBe(-1);
    expect(step(list(3), 0, -1)).toBe(-1);
  });

  test("wraps at the ends of a menu", () => {
    expect(step(list(3, { wrap: true }), 2, 1)).toBe(0);
    expect(step(list(3, { wrap: true }), 0, -1)).toBe(2);
  });

  test("skips rows that are not selectable", () => {
    const nav = list(5, { selectable: (i) => i !== 1 && i !== 2 });
    expect(step(nav, 0, 1)).toBe(3);
    expect(step(nav, 3, -1)).toBe(0);
  });

  test("from nothing highlighted, Down lands on the first row and Up on the last", () => {
    expect(step(list(4), -1, 1)).toBe(0);
    expect(step(list(4), -1, -1)).toBe(3);
  });

  test("-1 when nothing is selectable", () => {
    expect(step(list(0), -1, 1)).toBe(-1);
    expect(step(list(2, { wrap: true, selectable: () => false }), -1, 1)).toBe(-1);
  });
});

describe("listKey", () => {
  test("arrows move one row, and stay put at the ends of a list", () => {
    expect(listKey("ArrowDown", 1, list(3))).toEqual(move(2));
    expect(listKey("ArrowUp", 1, list(3))).toEqual(move(0));
    expect(listKey("ArrowDown", 2, list(3))).toEqual(move(2));
    expect(listKey("ArrowUp", 0, list(3))).toEqual(move(0));
  });

  test("arrows wrap in a menu, and give -1 when nothing is selectable", () => {
    expect(listKey("ArrowDown", 2, list(3, { wrap: true }))).toEqual(move(0));
    expect(listKey("ArrowDown", -1, list(2, { wrap: true, selectable: () => false }))).toEqual(move(-1));
  });

  test("Home and End go to the first and last selectable rows", () => {
    const nav = list(5, { selectable: (i) => i > 0 && i < 4 });
    expect(listKey("Home", 2, nav)).toEqual(move(1));
    expect(listKey("End", 2, nav)).toEqual(move(3));
  });

  test("Enter and Space choose the highlighted row, -1 included", () => {
    expect(listKey("Enter", 1, list(3))).toEqual(choose(1));
    expect(listKey(" ", 1, list(3))).toEqual(choose(1));
    expect(listKey("Enter", -1, list(3, { wrap: true }))).toEqual(choose(-1));
  });

  test("j/k move only when vim keys are on", () => {
    expect(listKey("j", 0, list(3))).toBeNull();
    expect(listKey("j", 0, list(3, { vim: true }))).toEqual(move(1));
    expect(listKey("k", 1, list(3, { vim: true }))).toEqual(move(0));
  });

  test("while typing, Home, End, Space and j/k are left to the text field", () => {
    const nav = list(3, { vim: true, typing: true });
    for (const key of ["Home", "End", " ", "j", "k"]) expect(listKey(key, 1, nav)).toBeNull();
    expect(listKey("ArrowDown", 1, nav)).toEqual(move(2));
    expect(listKey("Enter", 1, nav)).toEqual(choose(1));
  });

  test("leaves other keys alone", () => {
    for (const key of ["Escape", "Tab", "a", "ArrowLeft", "ArrowRight"]) expect(listKey(key, 1, list(3))).toBeNull();
  });

  describe("inline rows", () => {
    // Two rows, then a run of three side by side (a segmented control).
    const nav = list(5, { vim: true, inline: (i) => i >= 2 });

    test("Left/Right and h/l move along the run and stop at its ends", () => {
      expect(listKey("ArrowRight", 2, nav)).toEqual(move(3));
      expect(listKey("l", 3, nav)).toEqual(move(4));
      expect(listKey("ArrowRight", 4, nav)).toEqual(move(4));
      expect(listKey("h", 3, nav)).toEqual(move(2));
      expect(listKey("ArrowLeft", 2, nav)).toEqual(move(2));
    });

    test("Left/Right are left alone on a row outside a run", () => {
      expect(listKey("ArrowRight", 0, nav)).toBeNull();
      expect(listKey("h", 1, nav)).toBeNull();
    });

    test("Up and Down step over the run as one line", () => {
      expect(listKey("ArrowDown", 1, nav)).toEqual(move(2));
      expect(listKey("ArrowUp", 4, nav)).toEqual(move(1));
      expect(listKey("ArrowDown", 3, nav)).toEqual(move(3));
    });

    test("a run in the middle: Down leaves it for the row after", () => {
      const mid = list(4, { inline: (i) => i === 1 || i === 2 });
      expect(listKey("ArrowDown", 1, mid)).toEqual(move(3));
      expect(listKey("ArrowUp", 3, mid)).toEqual(move(2));
    });
  });
});
