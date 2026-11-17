import { describe, expect, test } from "bun:test";
import { indexGraph } from "../src/shared/graph.ts";
import type { Bead } from "../src/shared/types.ts";
import { buildGraph, compareIds, epicOf, parentScope, scopeFor, type GraphModel } from "../src/ui/lib/graph/model.ts";
import { bead } from "./support/fakes.ts";

const dep = (to: string, type: string) => ({ depends_on_id: to, type });
const index = (...beads: Bead[]) => indexGraph(beads);
const ids = (m: GraphModel | null) => m?.nodes.map((n) => n.id);
const edgeIds = (m: GraphModel | null) => m?.edges.map((e) => e.id).sort();

describe("compareIds", () => {
  test("sorts numeric suffixes naturally", () => {
    expect(["e.10", "e.2", "e.1"].sort(compareIds)).toEqual(["e.1", "e.2", "e.10"]);
  });
});

describe("buildGraph: epic scope", () => {
  const beads = [
    bead("e", { issue_type: "epic" }),
    bead("e.10", { parent: "e" }),
    bead("e.2", { parent: "e", dependencies: [dep("e.10", "blocks")] }),
    bead("e.2.1", { parent: "e.2", dependencies: [dep("x", "related")] }),
    bead("x", { dependencies: [dep("e.10", "discovered-from")] }),
    bead("y", { dependencies: [dep("x", "blocks")] }),
  ];
  const m = buildGraph({ kind: "epic", id: "e" }, index(...beads));

  test("members breadth first in natural id order, then ghosts", () => {
    expect(ids(m)).toEqual(["e", "e.2", "e.10", "e.2.1", "x"]);
    expect(m?.root).toBe("e");
    expect(m?.nodes.filter((n) => n.ghost).map((n) => n.id)).toEqual(["x"]);
    expect(m?.nodes.find((n) => n.id === "e.2.1")?.parent).toBe("e.2");
  });

  test("a ghost's own links to other outsiders are left out", () => {
    expect(ids(m)).not.toContain("y");
  });

  test("tree and link edges, pointed as the legend reads", () => {
    expect(edgeIds(m)).toEqual([
      "blocks:e.10>e.2", // e.2 depends on e.10 with blocks: e.10 blocks e.2
      "child:e.10",
      "child:e.2",
      "child:e.2.1",
      "discovered-from:x>e.10",
      "related:e.2.1>x",
    ]);
  });

  test("a missing bead gives null", () => {
    expect(buildGraph({ kind: "epic", id: "nope" }, index(...beads))).toBeNull();
  });
});

describe("buildGraph: link details", () => {
  test("related is one undirected edge per pair, from the smaller id", () => {
    const m = buildGraph(
      { kind: "epic", id: "e" },
      index(
        bead("e"),
        bead("e.1", { parent: "e", dependencies: [dep("e.2", "related")] }),
        bead("e.2", { parent: "e", dependencies: [dep("e.1", "related")] }),
      ),
    );
    expect(m?.edges.filter((e) => e.kind === "related")).toEqual([
      { id: "related:e.1>e.2", kind: "related", from: "e.1", to: "e.2" },
    ]);
  });

  test("supersedes runs from the newer bead; unknown types read as related; dangling deps are dropped", () => {
    const m = buildGraph(
      { kind: "epic", id: "e" },
      index(
        bead("e"),
        bead("e.1", { parent: "e", dependencies: [dep("e.2", "supersedes"), dep("gone", "blocks")] }),
        bead("e.2", { parent: "e", dependencies: [dep("e.1", "tracks")] }),
      ),
    );
    expect(edgeIds(m)).toEqual(["child:e.1", "child:e.2", "related:e.1>e.2", "supersedes:e.1>e.2"]);
  });
});

describe("buildGraph: bead scope", () => {
  // a - b - c - d by links; p is b's parent, k is b's child
  const beads = [
    bead("a"),
    bead("p", { issue_type: "epic" }),
    bead("b", { parent: "p", dependencies: [dep("a", "blocks")] }),
    bead("c", { dependencies: [dep("b", "related")] }),
    bead("d", { dependencies: [dep("c", "blocks")] }),
    bead("k", { parent: "b" }),
  ];
  const idx = index(...beads);

  test("one hop: links, parent and children, by distance then id", () => {
    const m = buildGraph({ kind: "bead", id: "b" }, idx);
    expect(ids(m)).toEqual(["b", "a", "c", "k", "p"]);
    expect(m?.nodes.some((n) => n.ghost)).toBe(false);
    expect(edgeIds(m)).toEqual(["blocks:a>b", "child:b", "child:k", "related:b>c"]);
  });

  test("two hops reach one further, with the edges between included beads", () => {
    const m = buildGraph({ kind: "bead", id: "b", hops: 2 }, idx);
    expect(ids(m)).toEqual(["b", "a", "c", "k", "p", "d"]);
    expect(edgeIds(m)).toContain("blocks:c>d");
  });

  test("two hops follow the tree one way only: no siblings, no children of linked beads", () => {
    const tree = index(
      bead("g", { issue_type: "epic" }),
      bead("p", { parent: "g", issue_type: "feature" }),
      bead("b", { parent: "p", dependencies: [dep("x", "blocks")] }),
      bead("sib", { parent: "p" }),
      bead("k", { parent: "b" }),
      bead("kk", { parent: "k" }),
      bead("x"),
      bead("xk", { parent: "x" }),
    );
    const m = buildGraph({ kind: "bead", id: "b", hops: 2 }, tree);
    expect(ids(m)).toEqual(["b", "k", "p", "x", "g", "kk"]);
  });

  test("a parent outside the neighbourhood gives no tree edge", () => {
    const m = buildGraph({ kind: "bead", id: "c" }, idx);
    expect(ids(m)).toEqual(["c", "b", "d"]);
    expect(m?.nodes.find((n) => n.id === "b")?.parent).toBeNull();
  });
});

describe("scope helpers", () => {
  const idx = index(
    bead("top", { issue_type: "epic" }),
    bead("mid", { parent: "top", issue_type: "feature" }),
    bead("leaf", { parent: "mid" }),
    bead("orphan"),
  );

  test("scopeFor: a tree for beads with children, a neighbourhood otherwise", () => {
    expect(scopeFor("mid", idx)).toEqual({ kind: "epic", id: "mid" });
    expect(scopeFor("leaf", idx)).toEqual({ kind: "bead", id: "leaf" });
  });

  test("parentScope: the tree one level up, or null at the top", () => {
    const mid = buildGraph({ kind: "epic", id: "mid" }, idx)!;
    expect(parentScope(mid, idx)).toEqual({ kind: "epic", id: "top" });
    const top = buildGraph({ kind: "epic", id: "top" }, idx)!;
    expect(parentScope(top, idx)).toBeNull();
  });

  test("epicOf: the nearest epic ancestor, skipping other types", () => {
    expect(epicOf("leaf", idx)).toBe("top");
    expect(epicOf("top", idx)).toBeNull();
    expect(epicOf("orphan", idx)).toBeNull();
  });

  test("epicOf survives a parent cycle", () => {
    const loop = index(bead("a", { parent: "b" }), bead("b", { parent: "a" }));
    expect(epicOf("a", loop)).toBeNull();
  });
});

describe("buildGraph: showClosed", () => {
  const closed = { status: "closed" };
  const beads = [
    bead("e", { issue_type: "epic", ...closed }),
    bead("e.1", { parent: "e", ...closed }), // closed leaf: hidden
    bead("e.2", { parent: "e", ...closed }), // closed, but has an open child: kept
    bead("e.2.1", { parent: "e.2" }),
    bead("e.3", { parent: "e", ...closed, dependencies: [dep("g", "related")] }),
    bead("g", { ...closed }), // closed ghost: hidden
    bead("h", { dependencies: [dep("e.2.1", "blocks")] }), // open ghost
  ];
  const idx = index(...beads);
  const scope = { kind: "epic", id: "e" } as const;

  test("default shows everything", () => {
    expect(ids(buildGraph(scope, idx))).toEqual(ids(buildGraph(scope, idx, { showClosed: true })));
    expect(ids(buildGraph(scope, idx))).toContain("e.1");
    expect(buildGraph(scope, idx)?.hiddenClosed).toBe(0);
  });

  test("hidden: root kept even when closed, closed leaves and closed ghosts dropped", () => {
    const m = buildGraph(scope, idx, { showClosed: false });
    expect(ids(m)).toEqual(["e", "e.2", "e.2.1", "h"]);
    expect(edgeIds(m)).toEqual(["blocks:e.2.1>h", "child:e.2", "child:e.2.1"]);
    expect(m?.hiddenClosed).toBe(3); // e.1, e.3, g
  });

  test("a closed bead with an open descendant stays so the tree stays connected", () => {
    const m = buildGraph(scope, idx, { showClosed: false });
    expect(m?.nodes.find((n) => n.id === "e.2.1")?.parent).toBe("e.2");
  });

  test("bead scope: a hidden closed bead is not walked through at 2 hops", () => {
    const hood = index(
      bead("c"),
      bead("a", { ...closed, dependencies: [dep("c", "blocks")] }), // a blocked by c, closed
      bead("b", { dependencies: [dep("a", "blocks")] }), // b blocked by a: only reachable through a
      bead("d", { dependencies: [dep("c", "related")] }),
    );
    const bs = { kind: "bead", id: "c", hops: 2 } as const;
    expect(ids(buildGraph(bs, hood))).toContain("b");
    const m = buildGraph(bs, hood, { showClosed: false });
    expect(ids(m)).toEqual(["c", "d"]);
    expect(m?.hiddenClosed).toBe(1);
  });

  test("bead scope: the centre stays when closed", () => {
    const m = buildGraph({ kind: "bead", id: "z" }, index(bead("z", closed), bead("y", closed)), { showClosed: false });
    expect(ids(m)).toEqual(["z"]);
  });
});
