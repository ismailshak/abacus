import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import { indexGraph } from "../src/shared/graph.ts";
import type { Bead, Config, Lane } from "../src/shared/types.ts";
import {
  buildEpicTree,
  bucketKey,
  firstChild,
  foldTarget,
  foldableKeys,
  looseKey,
  moveInTree,
  rollup,
  rollupLines,
  segmentOf,
  segmentsFor,
  stepEpic,
  treeFocusRule,
  visibleRow,
  type EpicTreeView,
  type TreeRow,
} from "../src/ui/lib/epic-tree.ts";
import { settle } from "../src/ui/lib/roving-focus.ts";
import { bead, ID_BUCKETS, LABEL_BUCKETS } from "./support/fakes.ts";

const NOW = Date.parse("2026-11-17T12:00:00Z");
const LANES: Lane[] = [
  { key: "backlog", name: "Backlog", statuses: ["open", "blocked"], write: "open", sort: "priority" },
  { key: "progress", name: "In Progress", statuses: ["in_progress"], write: "in_progress", sort: "started" },
  { key: "review", name: "Review", statuses: ["review"], write: "review", sort: "started" },
  { key: "done", name: "Done", statuses: ["closed"], write: "closed", sort: "recent" },
];
const CONFIG = {
  buckets: { ...LABEL_BUCKETS, names: { "b-work": "Work", "b-side": "Side projects" } },
  board: { lanes: LANES },
  statusNames: DEFAULT_CONFIG.statusNames,
};

const epic = (id: string, over: Partial<Bead> = {}) => bead(id, { issue_type: "epic", ...over });
const task = (id: string, parent: string | null, over: Partial<Bead> = {}) => bead(id, { parent, labels: [], ...over });
const blocks = (on: string) => [{ issue_id: "", depends_on_id: on, type: "blocks" as const }];

function tree(
  beads: Bead[],
  over: {
    showClosed?: boolean;
    folds?: Record<string, boolean>;
    config?: Pick<Config, "buckets" | "statusNames"> & { board: Pick<Config["board"], "lanes"> };
  } = {},
): EpicTreeView {
  return buildEpicTree(indexGraph(beads), over.config ?? CONFIG, {
    now: NOW,
    showClosed: over.showClosed ?? false,
    folds: over.folds ?? {},
  });
}

const show = (r: TreeRow): string =>
  "  ".repeat(r.depth) + (r.kind === "bucket" ? `[${r.name}]` : r.kind === "loose" ? "(no epic)" : r.key);
const shape = (view: EpicTreeView): string[] => view.visible.map(show);
const epicRow = (view: EpicTreeView, id: string) => {
  const r = view.byKey.get(id);
  if (r?.kind !== "epic") throw new Error(`no epic row ${id}`);
  return r;
};

describe("segments", () => {
  test("each status lands in its segment; blocked and custom statuses count with the first lane", () => {
    const seg = (over: Partial<Bead>) => segmentOf(bead("a", over), NOW, LANES);
    expect(seg({ status: "closed" })).toBe("closed");
    expect(seg({ status: "review" })).toBe("lane:review");
    expect(seg({ status: "in_progress" })).toBe("lane:progress");
    expect(seg({ status: "deferred" })).toBe("deferred");
    expect(seg({ defer_until: "2026-12-01T00:00:00Z" })).toBe("deferred");
    expect(seg({ defer_until: "2026-11-01T00:00:00Z" })).toBe("lane:backlog");
    expect(seg({ status: "blocked" })).toBe("lane:backlog");
    expect(seg({ status: "triage" })).toBe("lane:backlog");
  });

  test("a config with no review lane counts review beads with the first lane", () => {
    const lanes = LANES.filter((l) => l.key !== "review");
    expect(segmentOf(bead("a", { status: "review" }), NOW, lanes)).toBe("lane:backlog");
    expect(segmentsFor(lanes, CONFIG.statusNames).map((s) => s.id)).toEqual([
      "closed",
      "lane:progress",
      "lane:backlog",
      "deferred",
    ]);
  });
});

describe("segments with a closed-only first lane", () => {
  test("lane 0 keeps its segment, so a status in no lane is still counted", () => {
    const lanes: Lane[] = [
      { key: "done", name: "Done", statuses: ["closed"], write: "closed", sort: "recent" },
      { key: "progress", name: "In Progress", statuses: ["in_progress"], write: "in_progress", sort: "started" },
    ];
    const ids = segmentsFor(lanes, CONFIG.statusNames).map((s) => s.id);
    expect(ids).toContain("lane:done");
    const beads = [bead("a", { status: "triage" }), bead("b", { status: "in_progress" })];
    const r = rollup(beads, indexGraph(beads).byId, NOW, lanes, CONFIG.statusNames);
    expect(r.counts).toMatchObject({ "lane:done": 1, "lane:progress": 1 });
    expect(r.total).toBe(2);
  });
});

describe("roll-ups", () => {
  test("an epic counts every non-epic descendant, through sub-epics", () => {
    const view = tree([
      epic("e"),
      task("t1", "e", { status: "closed" }),
      task("t2", "e", { status: "in_progress" }),
      epic("s", { parent: "e" }),
      task("t3", "s", { status: "review" }),
      task("t3a", "t3", { status: "open" }),
      task("t4", "s", { status: "deferred" }),
    ]);
    const e = epicRow(view, "e").rollup;
    expect(e.total).toBe(5);
    expect(e.done).toBe(1);
    expect(e.counts).toEqual({
      closed: 1,
      "lane:review": 1,
      "lane:progress": 1,
      "lane:backlog": 1,
      deferred: 1,
    });
    expect(epicRow(view, "s").rollup.total).toBe(3);
  });

  test("blocked counts open blockers and status blocked, never closed beads", () => {
    const view = tree([
      epic("e"),
      task("x", null),
      task("a", "e", { dependencies: blocks("x") }),
      task("b", "e", { status: "blocked" }),
      task("c", "e", { status: "closed", dependencies: blocks("x") }),
      task("d", "e", { dependencies: blocks("gone") }),
    ]);
    expect(epicRow(view, "e").rollup.blocked).toBe(2);
  });

  test("a closed blocker does not block", () => {
    const view = tree([
      epic("e"),
      task("x", null, { status: "closed" }),
      task("a", "e", { dependencies: blocks("x") }),
    ]);
    const r = epicRow(view, "e").rollup;
    expect(r.blocked).toBe(0);
    expect(r.next?.id).toBe("a");
  });

  test("an epic with no work rolls up to zero", () => {
    const r = epicRow(tree([epic("e")]), "e").rollup;
    expect(r).toMatchObject({ total: 0, done: 0, blocked: 0, ready: 0, next: null });
  });
});

describe("next ready child", () => {
  test("follows bd ready: open, not deferred, not blocked; by priority then oldest", () => {
    const beads = [
      epic("e"),
      task("x", null),
      task("busy", "e", { status: "in_progress", priority: 0 }),
      task("held", "e", { priority: 0, dependencies: blocks("x") }),
      task("later", "e", { priority: 0, defer_until: "2026-12-01T00:00:00Z" }),
      task("parked", "e", { status: "deferred", priority: 0 }),
      task("old", "e", { priority: 1, created_at: "2026-01-01T00:00:00Z" }),
      task("young", "e", { priority: 1, created_at: "2026-06-01T00:00:00Z" }),
      task("low", "e", { priority: 3, created_at: "2025-01-01T00:00:00Z" }),
    ];
    const r = rollup(
      beads.filter((b) => b.parent === "e"),
      indexGraph(beads).byId,
      NOW,
      LANES,
      CONFIG.statusNames,
    );
    expect(r.next?.id).toBe("old");
    expect(r.ready).toBe(3);
  });

  test("reaches into sub-epics", () => {
    const view = tree([epic("e"), epic("s", { parent: "e" }), task("deep", "s", { priority: 0 }), task("top", "e")]);
    expect(epicRow(view, "e").rollup.next?.id).toBe("deep");
  });
});

describe("tree shape", () => {
  test("bucket, epic, sub-epic, then the bucket's No epic row; buckets by friendly name", () => {
    const view = tree([
      epic("w1", { labels: ["b-work"] }),
      epic("w1s", { parent: "w1", labels: [] }),
      epic("k1", { labels: ["b-side"] }),
      task("loose", null, { labels: ["b-work"] }),
    ]);
    expect(shape(view)).toEqual(["[Side projects]", "  k1", "[Work]", "  w1", "    w1s", "  (no epic)"]);
  });

  test("an epic without a bucket label takes its ancestor's; none at all goes last", () => {
    const view = tree([
      bead("holder", { labels: ["b-side"], status: "closed" }),
      epic("e", { parent: "holder", labels: [] }),
      epic("orphan", { labels: [] }),
      epic("w", { labels: ["b-work"] }),
    ]);
    expect(shape(view)).toEqual(["[Side projects]", "  e", "[Work]", "  w", "[No bucket]", "  orphan"]);
  });

  test("epics sort by priority, then age", () => {
    const view = tree([
      epic("b", { priority: 2, created_at: "2026-02-01T00:00:00Z" }),
      epic("a", { priority: 2, created_at: "2026-03-01T00:00:00Z" }),
      epic("c", { priority: 1 }),
    ]);
    expect(shape(view)).toEqual(["[Work]", "  c", "  b", "  a"]);
  });

  test("a bucket row counts its epics, sub-epics included", () => {
    const view = tree([epic("e"), epic("s", { parent: "e" }), epic("f")]);
    const b = view.byKey.get(bucketKey("b-work"));
    expect(b?.kind === "bucket" && b.epics).toBe(3);
  });
});

describe("the No epic row", () => {
  test("counts open work with no epic above it, in its bucket", () => {
    const view = tree([
      epic("e"),
      task("under", "e", { labels: ["b-work"] }),
      task("a", null, { labels: ["b-work"], status: "in_progress" }),
      task("b", null, { labels: ["b-work"] }),
      task("sub", "b"),
      task("done", null, { labels: ["b-work"], status: "closed" }),
      task("kb", null, { labels: ["b-side"] }),
    ]);
    const row = view.byKey.get(looseKey("b-work"));
    expect(row?.kind).toBe("loose");
    if (row?.kind !== "loose") return;
    expect(row.rollup.total).toBe(3);
    expect(row.rollup.done).toBe(0);
    expect(row.rollup.counts["lane:progress"]).toBe(1);
    expect(row.rollup.next?.id).toBe("b");
    expect(view.byKey.get(looseKey("b-side"))?.kind).toBe("loose");
  });

  test("is left out when a bucket has no loose open work", () => {
    const view = tree([epic("e"), task("t", "e"), task("old", null, { labels: ["b-work"], status: "closed" })]);
    expect(view.byKey.has(looseKey("b-work"))).toBe(false);
    expect(shape(view)).toEqual(["[Work]", "  e"]);
  });

  test("counts open work under a hidden closed epic, until closed epics show", () => {
    const beads = [
      epic("shut", { status: "closed" }),
      task("left", "shut"),
      task("leftKid", "left"),
      task("finished", "shut", { status: "closed" }),
      epic("open"),
      epic("closedSub", { parent: "open", status: "closed", labels: [] }),
      task("deep", "closedSub"),
    ];
    const hidden = tree(beads);
    const row = hidden.byKey.get(looseKey("b-work"));
    if (row?.kind !== "loose") throw new Error("no loose row");
    // "deep" stays with "open", the shown epic above its closed sub-epic.
    expect(row.rollup.total).toBe(2);
    expect(row.rollup.next?.id).toBe("left");
    expect(epicRow(hidden, "open").rollup.total).toBe(1);

    const shown = tree(beads, { showClosed: true });
    expect(shown.byKey.has(looseKey("b-work"))).toBe(false);
    expect(epicRow(shown, "shut").rollup.total).toBe(3);
  });

  test("a bucket with only loose work still shows", () => {
    expect(shape(tree([task("t", null, { labels: ["b-side"] })]))).toEqual(["[Side projects]", "  (no epic)"]);
  });
});

describe("closed epics", () => {
  const beads = [
    epic("open"),
    epic("shut", { status: "closed" }),
    epic("shutKid", { parent: "shut", labels: [] }),
    epic("doneSub", { parent: "open", status: "closed", labels: [] }),
  ];

  test("are hidden by default, and counted", () => {
    const view = tree(beads);
    expect(shape(view)).toEqual(["[Work]", "  open", "  shutKid"]);
    expect(view.hiddenClosed).toBe(2);
  });

  test("show when asked, after the open ones", () => {
    const view = tree(beads, { showClosed: true });
    expect(shape(view)).toEqual(["[Work]", "  open", "    doneSub", "  shut", "    shutKid"]);
    expect(view.hiddenClosed).toBe(0);
  });
});

describe("folding and moving", () => {
  const beads = [
    epic("e", { priority: 1 }),
    epic("s", { parent: "e" }),
    epic("f", { priority: 2 }),
    task("t", null, { labels: ["b-side"] }),
  ];

  test("a folded row hides everything under it; leaf epics cannot fold", () => {
    expect(shape(tree(beads, { folds: { e: true } }))).toEqual([
      "[Side projects]",
      "  (no epic)",
      "[Work]",
      "  e",
      "  f",
    ]);
    expect(shape(tree(beads, { folds: { [bucketKey("b-work")]: true } }))).toEqual([
      "[Side projects]",
      "  (no epic)",
      "[Work]",
    ]);
    const leaf = tree(beads, { folds: { f: true } });
    expect(leaf.byKey.get("f")?.folded).toBe(false);
    expect(foldableKeys(leaf)).toEqual([bucketKey("b-side"), bucketKey("b-work"), "e"]);
  });

  test("moves clamp at the ends; an unknown row starts at the top", () => {
    const view = tree(beads);
    expect(moveInTree(view, "s", "down")).toBe("f");
    expect(moveInTree(view, "f", "down")).toBe("f");
    expect(moveInTree(view, bucketKey("b-side"), "up")).toBe(bucketKey("b-side"));
    expect(moveInTree(view, "gone", "down")).toBe(bucketKey("b-side"));
    expect(moveInTree(view, "e", "last")).toBe("f");
    expect(moveInTree(tree([]), null, "down")).toBeNull();
  });

  test("a fold key acts on the row, or on the row holding a leaf", () => {
    const view = tree(beads);
    expect(foldTarget(view, "e")?.key).toBe("e");
    expect(foldTarget(view, "s")?.key).toBe("e");
    expect(foldTarget(view, looseKey("b-side"))?.key).toBe(bucketKey("b-side"));
    expect(foldTarget(view, "gone")).toBeNull();
  });

  test("a hidden row hands focus to its nearest shown ancestor", () => {
    const view = tree(beads, { folds: { [bucketKey("b-work")]: true } });
    expect(visibleRow(view, "s")).toBe(bucketKey("b-work"));
    expect(visibleRow(view, "gone")).toBe(bucketKey("b-side"));
  });

  test("the tree's focus stays on a shown row, or goes to its nearest shown ancestor", () => {
    const folded = treeFocusRule(tree(beads, { folds: { e: true } }));
    expect(settle("e", null, folded).key).toBe("e");
    expect(settle("s", null, folded).key).toBe("e");
    expect(settle(null, null, folded).key).toBe(bucketKey("b-side"));
    expect(settle(null, null, treeFocusRule(tree([]))).key).toBeNull();
  });

  test("stepEpic walks epic rows only, and stops at the ends", () => {
    const view = tree(beads);
    expect(stepEpic(view, bucketKey("b-side"), 1)).toBe("e");
    expect(stepEpic(view, "e", 1)).toBe("s");
    expect(stepEpic(view, "f", 1)).toBeNull();
    expect(stepEpic(view, "e", -1)).toBeNull();
    expect(stepEpic(view, null, -1)).toBe("f");
    expect(stepEpic(tree(beads, { folds: { e: true } }), "e", 1)).toBe("f");
  });

  test("firstChild finds the first shown row under a row", () => {
    expect(firstChild(tree(beads), "e")).toBe("s");
    expect(firstChild(tree(beads), "f")).toBeNull();
    expect(firstChild(tree(beads, { folds: { e: true } }), "e")).toBeNull();
  });
});

describe("tooltip lines", () => {
  test("spell out the breakdown, blocked and ready", () => {
    const view = tree([
      epic("e"),
      task("x", null),
      task("a", "e", { status: "closed" }),
      task("b", "e", { status: "review" }),
      task("c", "e", { dependencies: blocks("x") }),
      task("d", "e"),
    ]);
    const [breakdown = "", flow = ""] = rollupLines(epicRow(view, "e").rollup);
    // Counts from the data show up in the line they belong to.
    expect(breakdown).toContain("1 of 4");
    expect(breakdown).toContain("1 in review");
    expect(breakdown).toContain("2 open");
    expect(flow).toContain("1 blocked");
    expect(flow).toContain("1 ready");
  });

  test("open-only and empty variants", () => {
    const view = tree([
      task("a", null, { labels: ["b-work"] }),
      task("b", null, { labels: ["b-work"], status: "in_progress" }),
    ]);
    const row = view.byKey.get(looseKey("b-work"));
    if (row?.kind !== "loose") throw new Error("no loose row");
    const open = rollupLines(row.rollup, { openOnly: true });
    expect(open[0]).toContain("2 open");
    expect(open[0]).toContain("1 in progress");
    expect(open[1]).toContain("1 ready");
    expect(open).not.toEqual(rollupLines(row.rollup));
    const none = rollupLines(epicRow(tree([epic("e")]), "e").rollup);
    expect(none).toHaveLength(1);
    expect(none[0]).not.toMatch(/\d/);
  });
});

describe("buckets from the id", () => {
  const config = { buckets: ID_BUCKETS, board: { lanes: LANES }, statusNames: CONFIG.statusNames };

  test("epics and loose beads are placed by id key, named from config", () => {
    const view = tree(
      [
        epic("transit-1"),
        task("transit-P4_1.2", "transit-1"),
        epic("home-lab-1"),
        task("home-lab-2", null),
        epic("nohyphen"),
      ],
      { config },
    );
    const rows = view.visible.filter((r) => r.kind === "bucket");
    expect(rows.map((r) => (r.kind === "bucket" ? [r.label, r.name] : null))).toEqual([
      ["home-lab", "home-lab"],
      ["transit", "Transit"],
      [null, "No bucket"],
    ]);
    expect(shape(view)).toEqual([
      "[home-lab]",
      "  home-lab-1",
      "  (no epic)",
      "[Transit]",
      "  transit-1",
      "[No bucket]",
      "  nohyphen",
    ]);
  });

  test("a bead whose id does not match walks up to its parent's bucket", () => {
    const loose = bead("nohyphen", { parent: "transit-1", labels: [] });
    const view = tree([epic("transit-1", { status: "closed" }), loose], { config });
    expect(view.visible.map((r) => (r.kind === "bucket" ? r.label : undefined)).filter((l) => l !== undefined)).toEqual(
      ["transit"],
    );
  });
});
