import { describe, expect, test } from "bun:test";
import { ancestors, epicAncestors, nearestAncestorWhere, nearestEpic } from "../src/ui/lib/ancestry.ts";

type N = { id: string; parent: string | null; issue_type: string };
const n = (id: string, parent: string | null, issue_type = "task"): N => ({ id, parent, issue_type });
const mapOf = (...ns: N[]): Map<string, N> => new Map(ns.map((x) => [x.id, x]));
const ids = (b: N, byId: Map<string, N>): string[] => [...ancestors(b, byId)].map((x) => x.id);

describe("ancestors", () => {
  test("walks the parent chain nearest first, not including the bead", () => {
    const byId = mapOf(n("a", "b"), n("b", "c"), n("c", null));
    expect(ids(byId.get("a")!, byId)).toEqual(["b", "c"]);
  });

  test("a bead with no parent has none", () => {
    const byId = mapOf(n("a", null));
    expect(ids(byId.get("a")!, byId)).toEqual([]);
  });

  test("a missing parent is reported once with no bead, then the walk ends", () => {
    const byId = mapOf(n("a", "gone"));
    expect([...ancestors(byId.get("a")!, byId)]).toEqual([{ id: "gone", bead: undefined }]);
  });

  test("the walk ends at a missing link even when a higher parent exists", () => {
    const byId = mapOf(n("a", "b"), n("b", "gone"), n("top", null));
    expect(ids(byId.get("a")!, byId)).toEqual(["b", "gone"]);
  });

  test("a cycle back to the start stops without repeating", () => {
    const byId = mapOf(n("a", "b"), n("b", "a"));
    expect(ids(byId.get("a")!, byId)).toEqual(["b"]);
  });

  test("a cycle that does not include the start stops at the first repeat", () => {
    const byId = mapOf(n("s", "x"), n("x", "y"), n("y", "x"));
    expect(ids(byId.get("s")!, byId)).toEqual(["x", "y"]);
  });

  test("a bead that is its own parent has no ancestors", () => {
    const byId = mapOf(n("a", "a"));
    expect(ids(byId.get("a")!, byId)).toEqual([]);
  });

  test("the start need not be in the map", () => {
    const byId = mapOf(n("p", null));
    expect([...ancestors({ id: "free", parent: "p" }, byId)].map((x) => x.id)).toEqual(["p"]);
  });
});

describe("epicAncestors and nearestEpic", () => {
  const byId = mapOf(
    n("leaf", "mid"),
    n("mid", "inner", "task"),
    n("inner", "outer", "epic"),
    n("outer", null, "epic"),
    n("lone", null),
  );

  test("every epic above, nearest first, skipping non-epic intermediates", () => {
    expect(epicAncestors(byId.get("leaf")!, byId).map((e) => e.id)).toEqual(["inner", "outer"]);
    expect(nearestEpic(byId.get("leaf")!, byId)?.id).toBe("inner");
  });

  test("an epic that is the bead itself does not count, only epics above it", () => {
    expect(epicAncestors(byId.get("inner")!, byId).map((e) => e.id)).toEqual(["outer"]);
    expect(nearestEpic(byId.get("outer")!, byId)).toBeNull();
  });

  test("none when there is no epic above", () => {
    expect(epicAncestors(byId.get("lone")!, byId)).toEqual([]);
    expect(nearestEpic(byId.get("lone")!, byId)).toBeNull();
    const chain = mapOf(n("a", "b"), n("b", null));
    expect(nearestEpic(chain.get("a")!, chain)).toBeNull();
  });

  test("an epic above a missing parent is not reached", () => {
    const m = mapOf(n("a", "gone"), n("e", null, "epic"));
    expect(nearestEpic(m.get("a")!, m)).toBeNull();
  });

  test("survives a cycle, and a cycle of epics reports each once", () => {
    const loop = mapOf(n("a", "b", "epic"), n("b", "a", "epic"));
    expect(epicAncestors(loop.get("a")!, loop).map((e) => e.id)).toEqual(["b"]);
    const tail = mapOf(n("s", "x"), n("x", "y", "epic"), n("y", "x", "epic"));
    expect(epicAncestors(tail.get("s")!, tail).map((e) => e.id)).toEqual(["x", "y"]);
  });
});

describe("nearestAncestorWhere", () => {
  const byId = mapOf(n("a", "b"), n("b", "c"), n("c", "d"), n("d", null));

  test("returns the nearest ancestor that passes", () => {
    expect(nearestAncestorWhere(byId.get("a")!, byId, (id) => id === "c" || id === "d")).toBe("c");
  });

  test("never accepts the bead itself", () => {
    expect(nearestAncestorWhere(byId.get("a")!, byId, (id) => id === "a")).toBeNull();
  });

  test("tests a missing parent's id too, then stops", () => {
    const m = mapOf(n("a", "ghost"));
    expect(nearestAncestorWhere(m.get("a")!, m, (id) => id === "ghost")).toBe("ghost");
    expect(nearestAncestorWhere(m.get("a")!, m, () => false)).toBeNull();
  });

  test("null on a cycle with no match", () => {
    const loop = mapOf(n("a", "b"), n("b", "a"));
    expect(nearestAncestorWhere(loop.get("a")!, loop, () => false)).toBeNull();
  });
});
