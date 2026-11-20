import { describe, expect, test } from "bun:test";
import { hintsFor } from "../src/ui/lib/hints.ts";
import type { Binding } from "../src/ui/lib/keys.ts";

describe("top bar hints", () => {
  const bindings: Binding[] = [
    { seq: "x", command: "attention.toggle", scopes: ["tree"] },
    { seq: "j", command: "tree.down", scopes: ["tree"] },
    { seq: "S-ArrowUp", command: "tree.up", scopes: ["tree"] },
    { seq: "q", command: "tree.up", scopes: ["tree"] },
  ];

  test("keys come from the keymap; an unbound command drops out", () => {
    const tree = hintsFor("tree", bindings);
    expect(tree.map((h) => h.keys)).toContainEqual(["x"]);
    expect(hintsFor("board", bindings)).toEqual([]);
  });

  test("a hint that covers several commands lists each one's first key, as key caps", () => {
    const move = hintsFor("tree", bindings).find((h) => h.keys.includes("j"));
    expect(move?.keys).toEqual(["j", "Shift", "↑"]);
  });

  test("a hint with some commands unbound keeps the keys it has", () => {
    const only: Binding[] = [{ seq: "j", command: "tree.down", scopes: ["tree"] }];
    expect(hintsFor("tree", only).map((h) => h.keys)).toEqual([["j"]]);
  });
});
