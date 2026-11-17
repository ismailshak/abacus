import { describe, expect, test } from "bun:test";
import { hintsFor } from "../src/ui/lib/hints.ts";
import type { Binding } from "../src/ui/lib/keys.ts";

describe("top bar hints", () => {
  test("the board's hints are unchanged", () => {
    expect(hintsFor("board")).toEqual([
      { keys: ["j", "k", "h", "l"], label: "move" },
      { keys: ["H", "L"], label: "change lane" },
      { keys: ["↵"], label: "open" },
    ]);
  });

  test("the drawer shows its own keys, with Esc to close", () => {
    expect(hintsFor("attention")).toEqual([
      { keys: ["j", "k", "h", "l"], label: "move" },
      { keys: ["↵"], label: "open" },
      { keys: ["r"], label: "graph" },
      { keys: ["w"], label: "tree" },
      { keys: ["Esc"], label: "close" },
    ]);
  });

  test("the tree pane shows its own keys and points at the drawer", () => {
    expect(hintsFor("tree")).toEqual([
      { keys: ["j", "k"], label: "move" },
      { keys: ["↵"], label: "open" },
      { keys: ["z", "a"], label: "fold" },
      { keys: ["r"], label: "graph" },
      { keys: ["a"], label: "needs attention" },
    ]);
  });

  test("keys come from the keymap; an unbound command drops out", () => {
    const bindings: Binding[] = [{ seq: "x", command: "attention.toggle", scopes: ["tree"] }];
    expect(hintsFor("tree", bindings)).toEqual([{ keys: ["x"], label: "needs attention" }]);
    expect(hintsFor("board", bindings)).toEqual([]);
  });
});
