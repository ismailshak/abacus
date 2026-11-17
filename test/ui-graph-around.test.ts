import { describe, expect, test } from "bun:test";
import ELK from "elkjs/lib/elk.bundled.js";
import { indexGraph } from "../src/shared/graph.ts";
import type { Bead } from "../src/shared/types.ts";
import {
  aroundBands,
  aroundCounts,
  aroundRoles,
  bandRows,
  layoutAround,
  layoutFor,
  roleLabel,
  SIDE_ROWS,
} from "../src/ui/lib/graph/around.ts";
import { FAN_MIN, linkSides, NODE_H, NODE_W, type Rect } from "../src/ui/lib/graph/layout.ts";
import { buildGraph, type GraphModel } from "../src/ui/lib/graph/model.ts";
import { bead } from "./support/fakes.ts";

const dep = (to: string, type: string) => ({ depends_on_id: to, type });
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const mid = (r: Rect) => r.x + r.w / 2;
const around = (beads: Bead[], id: string, hops: 1 | 2 = 1): GraphModel =>
  buildGraph({ kind: "bead", id, hops }, indexGraph(beads))!;

function expectNoOverlaps(nodes: Map<string, Rect>) {
  const list = [...nodes];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [a, ra] = list[i]!;
      const [b, rb] = list[j]!;
      if (overlap(ra, rb)) throw new Error(`${a} overlaps ${b}`);
    }
  }
}

// c: parent p, children k1 k2, blocked by x, blocks y, related to r, discovered from s.
const hood: Bead[] = [
  bead("p", { issue_type: "epic" }),
  bead("c", { parent: "p", dependencies: [dep("x", "blocks"), dep("r", "related"), dep("s", "discovered-from")] }),
  bead("k1", { parent: "c" }),
  bead("k2", { parent: "c" }),
  bead("x"),
  bead("y", { dependencies: [dep("c", "blocks")] }),
  bead("r"),
  bead("s", { status: "closed" }),
];

describe("roles and counts", () => {
  test("each linked neighbour's role, as the peek labelled it", () => {
    const m = around(hood, "c");
    expect(Object.fromEntries(aroundRoles(m))).toEqual({ x: "blocker", y: "blocked", r: "related", s: "related" });
    expect(aroundCounts(m)).toEqual({ blockers: 1, blocked: 1, related: 2 });
  });

  test("labels read from the centre's side, with a closed variant", () => {
    expect(roleLabel("blocker", false)).toBe("Blocks this");
    expect(roleLabel("blocker", true)).toBe("Was blocking");
    expect(roleLabel("blocked", false)).toBe("Waiting on this");
    expect(roleLabel("related", true)).toBe("Related");
  });

  test("a lone bead has nothing around it", () => {
    const m = around([bead("solo")], "solo");
    expect(aroundCounts(m)).toEqual({ blockers: 0, blocked: 0, related: 0 });
    const out = layoutAround(m);
    expect([...out.nodes.keys()]).toEqual(["solo"]);
    expect(out.links).toEqual([]);
  });
});

describe("bands", () => {
  test("parents and blockers above, children and dependents below, soft links level", () => {
    const place = aroundBands(around(hood, "c"));
    const band = (id: string) => place.get(id)!.band;
    expect([band("p"), band("x")]).toEqual([-1, -1]);
    expect([band("k1"), band("k2"), band("y")]).toEqual([1, 1, 1]);
    expect([band("r"), band("s")]).toEqual([0, 0]);
    expect(place.get("s")!.side).toBe("left");
    expect(place.get("r")!.side).toBe("right");
  });

  test("two hops keep going the same way", () => {
    const beads: Bead[] = [
      bead("g", { issue_type: "epic" }),
      bead("p", { parent: "g", issue_type: "feature" }),
      bead("c", { parent: "p", dependencies: [dep("x", "blocks")] }),
      bead("x", { dependencies: [dep("xx", "blocks")] }),
      bead("xx"),
      bead("k", { parent: "c" }),
      bead("kk", { parent: "k" }),
      bead("y", { dependencies: [dep("c", "blocks")] }),
      bead("yy", { dependencies: [dep("y", "blocks")] }),
    ];
    const place = aroundBands(around(beads, "c", 2));
    const band = (id: string) => place.get(id)!.band;
    expect([band("g"), band("xx")]).toEqual([-2, -2]);
    expect([band("kk"), band("yy")]).toEqual([2, 2]);
  });
});

describe("layoutAround", () => {
  test("the bead in the middle: parent straight above, children below, blockers above, soft links beside", () => {
    const m = around(hood, "c");
    const out = layoutAround(m);
    expect(out.nodes.size).toBe(m.nodes.length);
    expectNoOverlaps(out.nodes);
    const at = (id: string) => out.nodes.get(id)!;
    const c = at("c");
    expect(mid(at("p"))).toBeCloseTo(mid(c));
    expect((mid(at("k1")) + mid(at("k2"))) / 2).toBeCloseTo(mid(c));
    expect(at("x").y + NODE_H).toBeLessThan(c.y);
    expect(at("y").y).toBeGreaterThan(c.y + NODE_H);
    expect(at("k1").y).toBeGreaterThan(c.y + NODE_H);
    expect(at("s").x + NODE_W).toBeLessThan(c.x);
    expect(at("r").x).toBeGreaterThan(c.x + NODE_W);
    expect(at("r").y).toBeCloseTo(c.y);
  });

  test("tree edges ride the buses; links are curves, sideways for level beads", () => {
    const out = layoutAround(around(hood, "c"));
    expect(out.tree.map((t) => t.parent).sort()).toEqual(["c", "p"]);
    const links = new Map(out.links.map((l) => [l.edge.id, l.d]));
    expect([...links.keys()].sort()).toEqual(["blocks:c>y", "blocks:x>c", "discovered-from:c>s", "related:c>r"]);
    const c = out.nodes.get("c")!;
    // Leaves c by its right edge towards r, and by its left edge towards s.
    expect(links.get("related:c>r")!.startsWith(`M${c.x + c.w},`)).toBe(true);
    expect(links.get("discovered-from:c>s")!.startsWith(`M${c.x},`)).toBe(true);
  });

  test("many leaf children fan out under the bead", () => {
    const beads: Bead[] = [
      bead("c"),
      ...Array.from({ length: FAN_MIN + 2 }, (_, i) => bead(`c.${i + 1}`, { parent: "c" })),
    ];
    const m = around(beads, "c");
    const out = layoutAround(m);
    expect(out.nodes.size).toBe(m.nodes.length);
    expectNoOverlaps(out.nodes);
    const c = out.nodes.get("c")!;
    for (const [id, r] of out.nodes) if (id !== "c") expect(r.y).toBeGreaterThan(c.y + NODE_H);
    expect(out.links).toEqual([]);
  });

  test("many related beads split into columns on both sides", () => {
    const n = 2 * SIDE_ROWS + 2;
    const beads: Bead[] = [
      bead("c", { dependencies: Array.from({ length: n }, (_, i) => dep(`r${i}`, "related")) }),
      ...Array.from({ length: n }, (_, i) => bead(`r${i}`)),
    ];
    const out = layoutAround(around(beads, "c"));
    expectNoOverlaps(out.nodes);
    const c = out.nodes.get("c")!;
    const xs = [...out.nodes].filter(([id]) => id !== "c").map(([, r]) => r.x);
    expect(xs.filter((x) => x < c.x).length).toBe(n / 2);
    expect(xs.filter((x) => x > c.x).length).toBe(n / 2);
  });

  test("a crowded two-hop neighbourhood still has no overlaps", () => {
    const beads: Bead[] = [
      bead("g", { issue_type: "epic" }),
      bead("p", { parent: "g", issue_type: "feature" }),
      bead("c", {
        parent: "p",
        dependencies: [...Array.from({ length: 8 }, (_, i) => dep(`x${i}`, "blocks")), dep("r", "related")],
      }),
      ...Array.from({ length: 8 }, (_, i) => bead(`x${i}`, { dependencies: [dep(`xx${i}`, "blocks")] })),
      ...Array.from({ length: 8 }, (_, i) => bead(`xx${i}`)),
      ...Array.from({ length: 9 }, (_, i) => bead(`k${i}`, { parent: "c" })),
      bead("kk", { parent: "k0" }),
      bead("r", { dependencies: [dep("rr", "related")] }),
      bead("rr"),
      ...Array.from({ length: 5 }, (_, i) => bead(`y${i}`, { dependencies: [dep("c", "blocks")] })),
    ];
    const m = around(beads, "c", 2);
    const out = layoutAround(m);
    expect(out.nodes.size).toBe(m.nodes.length);
    expectNoOverlaps(out.nodes);
    for (const r of out.nodes.values()) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(out.width);
      expect(r.y + r.h).toBeLessThanOrEqual(out.height);
    }
    // rr joined r's side of the centre.
    expect(out.nodes.get("rr")!.x).toBeGreaterThanOrEqual(out.nodes.get("r")!.x);
    expect(out.nodes.get("rr")!.x).toBeGreaterThan(out.nodes.get("c")!.x);
  });
});

describe("bandRows", () => {
  const item = (id: string) => ({ id, w: NODE_W, h: NODE_H });
  test("the core sits in the middle with neighbours either side", () => {
    const [row] = bandRows([item("p")], [item("a")], [item("b")]);
    expect(row!.map((p) => p.item.id)).toEqual(["a", "p", "b"]);
    expect(row![1]!.x).toBe(-NODE_W / 2);
  });

  test("past six a row wraps, centred", () => {
    const rows = bandRows(
      [],
      [],
      Array.from({ length: 8 }, (_, i) => item(`b${i}`)),
    );
    expect(rows.map((r) => r.length)).toEqual([6, 2]);
    const last = rows[1]!;
    expect(last[0]!.x + (last[1]!.x + NODE_W)).toBeCloseTo(0);
  });
});

describe("layoutFor", () => {
  test("bead scope by hand, epic scope by ELK", async () => {
    const idx = indexGraph(hood);
    const bead = await layoutFor(buildGraph({ kind: "bead", id: "c" }, idx)!, new ELK());
    expect(bead.elkMs).toBe(0);
    const epic = await layoutFor(buildGraph({ kind: "epic", id: "p" }, idx)!, new ELK());
    expect(epic.nodes.has("c")).toBe(true);
  });
});

describe("linkSides sideways", () => {
  test("level beads link edge to edge", () => {
    const a = { x: 0, y: 0, w: NODE_W, h: NODE_H };
    const b = { x: 400, y: 100, w: NODE_W, h: NODE_H };
    expect(linkSides(a, b, true)).toEqual(["right", "left"]);
    expect(linkSides(b, a, true)).toEqual(["left", "right"]);
    expect(linkSides(a, b)).toEqual(["bottom", "top"]);
  });
});
