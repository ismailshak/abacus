import { describe, expect, test } from "bun:test";
// The bundled build runs ELK in-process; the app runs the same engine in a worker.
import ELK from "elkjs/lib/elk.bundled.js";
import { indexGraph } from "../src/shared/graph.ts";
import type { Bead } from "../src/shared/types.ts";
import {
  alignRows,
  blockersFirst,
  blocksLevels,
  busTargets,
  centreRoot,
  FAN_MID_GAP,
  FAN_MIN,
  fanCells,
  fanColumns,
  layoutGraph,
  linkSides,
  makeFan,
  NODE_H,
  NODE_W,
  prepareLayout,
  spreadAnchors,
  treeLines,
  type Rect,
} from "../src/ui/lib/graph/layout.ts";
import { buildGraph, type GraphEdge } from "../src/ui/lib/graph/model.ts";
import { bead } from "./support/fakes.ts";

const blocks = (from: string, to: string): GraphEdge => ({ id: `blocks:${from}>${to}`, kind: "blocks", from, to });
const r = (x: number, y: number, w = NODE_W, h = NODE_H): Rect => ({ x, y, w, h });
const dep = (to: string, type: string) => ({ depends_on_id: to, type });
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("ordering", () => {
  test("blockersFirst puts blockers ahead, then natural id order", () => {
    expect(blockersFirst(["a.3", "a.10", "a.2"], [blocks("a.10", "a.2")])).toEqual(["a.3", "a.10", "a.2"]);
    expect(blockersFirst(["c", "b", "a"], [])).toEqual(["a", "b", "c"]);
  });

  test("blockersFirst still lists everything in a cycle", () => {
    expect(blockersFirst(["a", "b"], [blocks("a", "b"), blocks("b", "a")]).sort()).toEqual(["a", "b"]);
  });

  test("blocksLevels gives blocks depth among the members only", () => {
    const edges = [blocks("a", "b"), blocks("b", "c"), blocks("x", "a")];
    expect(blocksLevels(["a", "b", "c", "d"], edges)).toEqual([["a", "d"], ["b"], ["c"]]);
  });
});

describe("fans", () => {
  test("column count is even, never shrinks as the fan grows, and stays within a bounded range", () => {
    const cols = [7, 9, 16, 17, 30, 80, 400].map(fanColumns);
    for (const c of cols) expect(c % 2).toBe(0);
    for (let i = 1; i < cols.length; i++) expect(cols[i]!).toBeGreaterThanOrEqual(cols[i - 1]!);
    expect(cols.at(-1)!).toBeGreaterThan(cols[0]!);
    expect(cols.at(-1)).toBe(fanColumns(10_000));
  });

  test("members fill rows by blocks level, chunked by columns", () => {
    const members = Array.from({ length: 9 }, (_, i) => `n${i}`);
    const fan = makeFan("p", members, [blocks("n0", "n8")]);
    expect(fan.cols).toBe(4);
    expect(fan.rows).toEqual([["n0", "n1", "n2", "n3"], ["n4", "n5", "n6", "n7"], ["n8"]]);
    expect(fan.id).toBe("fan:p");
  });

  test("cells stagger either side of a clear middle gap, the odd one out on the right", () => {
    const members = Array.from({ length: 7 }, (_, i) => `n${i}`);
    const fan = makeFan("p", members);
    const cells = fanCells(fan);
    const mid = fan.w / 2;
    for (const p of cells.values()) {
      const cell = r(p.x, p.y);
      // Nothing covers the trunk's gap, and every cell sits inside the fan.
      expect(cell.x + cell.w <= mid - FAN_MID_GAP / 2 || cell.x >= mid + FAN_MID_GAP / 2).toBe(true);
      expect(cell.x).toBeGreaterThanOrEqual(0);
      expect(cell.x + cell.w).toBeLessThanOrEqual(fan.w + 0.001);
      expect(cell.y + cell.h).toBeLessThanOrEqual(fan.h);
    }
    // Row two holds three: one left of the gap, two right.
    const second = fan.rows[1]!.map((id) => cells.get(id)!.x);
    expect(second.filter((x) => x < mid)).toHaveLength(1);
    expect(second.filter((x) => x > mid)).toHaveLength(2);
    const all = [...cells.values()].map((p) => r(p.x, p.y));
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) expect(overlap(all[i]!, all[j]!)).toBe(false);
  });
});

describe("post-processing", () => {
  test("alignRows top-aligns boxes that share a layer", () => {
    const tall = r(0, 100, 400, 200);
    const centred = r(500, 174);
    const below = r(0, 400);
    const placed = new Map([
      ["tall", tall],
      ["c", centred],
      ["below", below],
    ]);
    alignRows(placed);
    expect(centred.y).toBe(100);
    expect(below.y).toBe(400);
  });

  test("centreRoot centres the root over its children's span (a fan counts once)", () => {
    const prep = {
      kids: new Map([["root", ["a", "f1", "f2"]]]),
      box: new Map([
        ["f1", "fan:root"],
        ["f2", "fan:root"],
      ]),
    };
    const placed = new Map([
      ["root", r(0, 0)],
      ["a", r(0, 100)],
      ["fan:root", r(300, 100, 900, 300)],
    ]);
    const nodes = new Map([["root", placed.get("root")!]]);
    centreRoot("root", prep, placed, nodes);
    expect(nodes.get("root")!.x).toBe(600 - NODE_W / 2);
  });

  test("centreRoot stays put when the centred spot is taken", () => {
    const prep = { kids: new Map([["root", ["a", "b"]]]), box: new Map<string, string>() };
    const placed = new Map([
      ["root", r(0, 0)],
      ["blocker", r(250, 0)],
      ["a", r(0, 100)],
      ["b", r(600, 100)],
    ]);
    const nodes = new Map([["root", placed.get("root")!]]);
    centreRoot("root", prep, placed, nodes);
    expect(nodes.get("root")!.x).toBe(0);
  });

  test("treeLines puts the bus in the channel just above the children", () => {
    const prep = { kids: new Map([["p", ["a", "b"]]]), box: new Map<string, string>(), fans: [] };
    // p's bottom is at 52, but its children start at 300 (a taller neighbour pushed them down).
    const nodes = new Map([
      ["p", r(100, 0)],
      ["a", r(0, 300)],
      ["b", r(300, 300)],
    ]);
    const [line] = treeLines(prep, new Map(nodes), nodes);
    expect(line!.parent).toBe("p");
    // Read the path back as geometry: the trunk drops from the parent's bottom centre to the bus,
    // and the bus runs level across the children's centres, clear of both the parent and the children.
    const trunk = [...line!.d.matchAll(/M([\d.-]+),([\d.-]+)V([\d.-]+)/g)].map((m) => m.slice(1).map(Number))[0]!;
    const bus = [...line!.d.matchAll(/M([\d.-]+),([\d.-]+)H([\d.-]+)/g)].map((m) => m.slice(1).map(Number))[0]!;
    const parent = nodes.get("p")!;
    const [a, b] = [nodes.get("a")!, nodes.get("b")!];
    expect(trunk[0]).toBe(parent.x + parent.w / 2);
    expect(trunk[1]).toBe(parent.y + parent.h);
    const busY = trunk[2]!;
    expect(busY).toBeGreaterThan(parent.y + parent.h);
    expect(busY).toBeLessThan(a!.y);
    // Just above the children, not hugging the parent that is far away.
    expect(a!.y - busY).toBeLessThan(busY - (parent.y + parent.h));
    expect(bus[1]).toBe(busY);
    expect(Math.min(bus[0]!, bus[2]!)).toBeLessThanOrEqual(a!.x + a!.w / 2);
    expect(Math.max(bus[0]!, bus[2]!)).toBeGreaterThanOrEqual(b!.x + b!.w / 2);
  });

  test("linkSides: down, up, or an arch within a row", () => {
    expect(linkSides(r(0, 0), r(0, 100))).toEqual(["bottom", "top"]);
    expect(linkSides(r(0, 100), r(0, 0))).toEqual(["top", "bottom"]);
    expect(linkSides(r(0, 0), r(300, 10))).toEqual(["top", "top"]);
  });

  test("spreadAnchors stays inside the node and clear of the middle", () => {
    const node = r(0, 0, 200);
    for (const n of [1, 2, 3, 5]) {
      const xs = spreadAnchors(node, n);
      expect(xs).toHaveLength(n);
      for (const x of xs) {
        expect(Math.abs(x - 100)).toBeGreaterThanOrEqual(10);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(200);
      }
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    }
  });
});

describe("layoutGraph with ELK", () => {
  // An epic with a small subtree, a wide set of leaves (a fan) and one outside neighbour.
  const leaves = Array.from({ length: FAN_MIN + 2 }, (_, i) => `e.${i + 3}`);
  const beads: Bead[] = [
    bead("e", { issue_type: "epic" }),
    bead("e.1", { parent: "e" }),
    bead("e.1.1", { parent: "e.1" }),
    bead("e.2", { parent: "e", dependencies: [dep("e.1", "blocks")] }),
    bead("e.2.1", { parent: "e.2", dependencies: [dep("x", "related")] }),
    ...leaves.map((id, i) => bead(id, { parent: "e", dependencies: i === 1 ? [dep(leaves[0]!, "blocks")] : [] })),
    bead("x"),
  ];
  const model = buildGraph({ kind: "epic", id: "e" }, indexGraph(beads))!;
  const elk = new ELK();

  test("leaves of a wide parent become one fan box", () => {
    const prep = prepareLayout(model);
    expect(prep.fans).toHaveLength(1);
    expect(prep.fans[0]!.rows.flat().sort()).toEqual([...leaves].sort());
    expect(prep.elk.children?.some((c) => c.id === "fan:e")).toBe(true);
    expect(prep.elk.children?.some((c) => leaves.includes(c.id))).toBe(false);
  });

  test("every node is placed, none overlap, the root is on top and centred", async () => {
    const out = await layoutGraph(model, elk);
    expect([...out.nodes.keys()].sort()).toEqual(model.nodes.map((n) => n.id).sort());
    const rects = [...out.nodes.values()];
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i]!, rects[j]!)).toBe(false);
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(out.width);
      expect(rect.y + rect.h).toBeLessThanOrEqual(out.height);
    }
    const root = out.nodes.get("e")!;
    expect(Math.min(...rects.map((x) => x.y))).toBe(root.y);
    const kids = ["e.1", "e.2", ...leaves].map((id) => out.nodes.get(id)!);
    const span = (Math.min(...kids.map((k) => k.x)) + Math.max(...kids.map((k) => k.x + k.w))) / 2;
    expect(Math.abs(root.x + root.w / 2 - span)).toBeLessThan(1);
  });

  test("a blocked leaf sits in a row below its blocker; links are drawn for non-tree edges", async () => {
    const out = await layoutGraph(model, elk);
    expect(out.nodes.get(leaves[1]!)!.y).toBeGreaterThan(out.nodes.get(leaves[0]!)!.y);
    expect(out.tree.map((t) => t.parent).sort()).toEqual(["e", "e.1", "e.2"]);
    const kinds = out.links.map((l) => l.edge.kind).sort();
    expect(kinds).toEqual(["blocks", "blocks", "related"]);
    for (const l of out.links) expect(l.d).toMatch(/^M[\d.-]+,[\d.-]+C/);
  });

  test("a fan draws no box: every leaf gets its own drop from a bus line", async () => {
    const out = await layoutGraph(model, elk);
    // Only beads are placed; the fan's box is a layout device and is never drawn.
    expect([...out.nodes.keys()].some((id) => id.startsWith("fan:"))).toBe(false);
    const tree = out.tree.find((t) => t.parent === "e")!.d;
    // Vertical segments "Mx,yVy2", and horizontal ones "Mx,yHx2".
    const drops = [...tree.matchAll(/M([\d.-]+),([\d.-]+)V([\d.-]+)/g)].map((m) => m.slice(1).map(Number));
    const buses = [...tree.matchAll(/M([\d.-]+),([\d.-]+)H([\d.-]+)/g)].map((m) => m.slice(1).map(Number));
    for (const id of leaves) {
      const n = out.nodes.get(id)!;
      const cx = n.x + n.w / 2;
      const drop = drops.find(([x, , y2]) => Math.abs(x! - cx) < 1 && Math.abs(y2! - n.y) < 1);
      expect(drop).toBeDefined();
      // The drop hangs from a bus that spans it.
      const [, y1] = drop!;
      const bus = buses.find(([x1, y, x2]) => Math.abs(y! - y1!) < 1 && x1! - 1 <= cx && cx <= x2! + 1);
      expect(bus).toBeDefined();
    }
  });

  test("a bead neighbourhood lays out too", async () => {
    const m = buildGraph({ kind: "bead", id: "e.2", hops: 2 }, indexGraph(beads))!;
    const out = await layoutGraph(m, elk);
    expect(out.nodes.size).toBe(m.nodes.length);
  });
});

describe("busTargets", () => {
  test("a bus reaches only the nearest row of children; the rest are left to curves", () => {
    const prep = { kids: new Map([["p", ["a", "b", "c"]]]), box: new Map<string, string>(), fans: [] };
    const nodes = new Map([
      ["p", r(0, 0)],
      ["a", r(0, 100)],
      ["b", r(300, 100)],
      ["c", r(0, 300)],
    ]);
    expect(
      busTargets(prep, new Map(nodes), nodes)
        .get("p")
        ?.map((t) => t.id),
    ).toEqual(["a", "b"]);
  });

  test("a parent with a child laid out lower draws that child as a curve", async () => {
    // b blocks k, and both are children of p: k lands a row below b.
    const beads: Bead[] = [
      bead("p"),
      bead("b", { parent: "p" }),
      bead("k", { parent: "p", dependencies: [dep("b", "blocks")] }),
    ];
    const m = buildGraph({ kind: "bead", id: "p" }, indexGraph(beads))!;
    const out = await layoutGraph(m, new ELK());
    expect(out.nodes.get("k")!.y).toBeGreaterThan(out.nodes.get("b")!.y);
    expect(out.links.map((l) => l.edge.id).sort()).toEqual(["blocks:b>k", "child:k"]);
  });
});
