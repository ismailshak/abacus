import { beforeEach, describe, expect, test } from "bun:test";
import { back, follow, popped, pushed, type Nav } from "../src/ui/lib/history.ts";

describe("history helpers", () => {
  test("pushed puts the current bead on top, but not when there is none or the link points at it", () => {
    expect(pushed(["a"], "b", "c")).toEqual(["a", "b"]);
    expect(pushed(["a"], null, "c")).toEqual(["a"]);
    expect(pushed(["a"], "b", "b")).toEqual(["a"]);
  });

  test("popped takes the newest bead that still exists and drops the deleted ones above it", () => {
    expect(popped(["a", "b", "c"], () => true)).toEqual({ id: "c", rest: ["a", "b"] });
    expect(popped(["a", "b", "c"], (id) => id !== "c")).toEqual({ id: "b", rest: ["a"] });
    expect(popped(["a", "b"], () => false)).toBeNull();
    expect(popped([], () => true)).toBeNull();
  });
});

// ui.svelte.ts uses runes, which bun test cannot compile, so these run on the plain Nav it hands to follow/back.
// openBead (board, j/k) only sets openId; closeBead resets both fields.
describe("modal Back stack", () => {
  const all = () => true;
  let nav: Nav;
  beforeEach(() => {
    nav = { openId: "a", history: [] }; // opened from the board: empty stack
  });

  test("following links pushes, and Back walks the hops in reverse order", () => {
    follow(nav, "b");
    follow(nav, "c");
    expect(nav).toEqual({ openId: "c", history: ["a", "b"] });
    expect(back(nav, all)).toBe(true);
    expect(nav.openId).toBe("b");
    expect(back(nav, all)).toBe(true);
    expect(nav).toEqual({ openId: "a", history: [] });
    expect(back(nav, all)).toBe(false);
    expect(nav.openId).toBe("a");
  });

  test("following a link to the bead already shown does not push", () => {
    follow(nav, "a");
    expect(nav.history).toEqual([]);
  });

  test("j/k moves openId directly and leaves the stack as it is", () => {
    follow(nav, "b");
    nav.openId = "c";
    expect(nav.history).toEqual(["a"]);
    expect(back(nav, all)).toBe(true);
    expect(nav.openId).toBe("a");
  });

  test("Back skips a bead that was deleted meanwhile", () => {
    follow(nav, "b");
    follow(nav, "c");
    expect(back(nav, (id) => id !== "b")).toBe(true);
    expect(nav).toEqual({ openId: "a", history: [] });
  });

  test("Back with only deleted beads left empties the stack and stays put", () => {
    follow(nav, "b");
    expect(back(nav, () => false)).toBe(false);
    expect(nav).toEqual({ openId: "b", history: [] });
  });
});
