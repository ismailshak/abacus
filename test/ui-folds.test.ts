import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import {
  boardFocusRule,
  boardOptions,
  buildBoard,
  findStop,
  groupAt,
  groupHead,
  headStop,
  moveWithinLane,
  type BoardView,
} from "../src/ui/lib/board.ts";
import { foldRows, isFolded, parseFolds, visibleSlot, withFolds } from "../src/ui/lib/folds.ts";
import { headerParent, slotRowIndex, type LaneRow } from "../src/ui/lib/nesting.ts";
import { readPref, writePref } from "../src/ui/lib/prefs.ts";
import { settle } from "../src/ui/lib/roving-focus.ts";
import { bead } from "./support/fakes.ts";

const NOW = Date.parse("2026-11-17T12:00:00Z");
const opts = () =>
  boardOptions(
    { ...DEFAULT_CONFIG, board: { ...DEFAULT_CONFIG.board, doneWindowDays: 7, showEpicCards: false } },
    false,
    NOW,
  );
const progress = (id: string, over = {}) =>
  bead(id, { status: "in_progress", started_at: "2026-11-10T00:00:00Z", ...over });
const label = (r: LaneRow) => (r.kind === "header" ? `[hdr ${r.parentId}]` : (r.sub ? "  " : "") + r.bead.id);
const shown = (view: BoardView, lane: number) => view.lanes[lane]?.visible.map(label);

describe("fold defaults and overrides", () => {
  test("every group starts open, Backlog's included", () => {
    expect(isFolded({}, "p:backlog")).toBe(false);
    expect(isFolded({}, "p:progress")).toBe(false);
  });

  test("an override wins either way, and only for its own group", () => {
    const ov = { "p:backlog": false, "p:progress": true };
    expect(isFolded(ov, "p:backlog")).toBe(false);
    expect(isFolded(ov, "p:progress")).toBe(true);
    expect(isFolded(ov, "q:progress")).toBe(false);
  });

  test("withFolds sets several groups and leaves the input alone", () => {
    const ov = Object.freeze({ a: true });
    expect(withFolds(ov, ["b", "c"], false)).toEqual({ a: true, b: false, c: false });
    expect(ov).toEqual({ a: true });
  });

  test("parseFolds keeps booleans and drops everything else", () => {
    expect(parseFolds({ a: true, b: false, c: 1, d: "x", e: null })).toEqual({ a: true, b: false });
    for (const bad of [null, undefined, "x", 3, [true]]) expect(parseFolds(bad)).toEqual({});
  });
});

describe("preferences storage", () => {
  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };

  test("round-trips JSON", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    expect(readPref("k", storage)).toBeUndefined();
    expect(writePref("k", { a: true }, storage)).toBe(true);
    expect(readPref("k", storage)).toEqual({ a: true });
  });

  test("storage that throws, is missing or holds junk is no value, never an error", () => {
    expect(readPref("k", throwing)).toBeUndefined();
    expect(writePref("k", 1, throwing)).toBe(false);
    expect(readPref("k", null)).toBeUndefined();
    expect(writePref("k", 1, null)).toBe(false);
    expect(readPref("k", { getItem: () => "{not json" })).toBeUndefined();
    expect(parseFolds(readPref("k", throwing))).toEqual({});
  });
});

describe("hidden rows", () => {
  const beads = [bead("p"), bead("s1", { parent: "p" }), bead("s2", { parent: "p" }), bead("x", { priority: 4 })];

  test("a folded group's subtasks leave the rows but still count and stay in items", () => {
    const view = buildBoard(beads, opts(), null, { "p:backlog": true });
    expect(shown(view, 0)).toEqual(["p", "x"]);
    expect(view.lanes[0]?.rows.map(label)).toEqual(["p", "  s1", "  s2", "x"]);
    expect(view.lanes[0]?.items.map((b) => b.id)).toEqual(["p", "s1", "s2", "x"]);
    expect(view.lanes[0]?.total).toBe(4);
    expect(view.lanes[0]?.groups.get("p:backlog")).toEqual({ count: 2, folded: true });
  });

  test("with no override a group is open and shows its subtasks", () => {
    const view = buildBoard(beads, opts());
    expect(shown(view, 0)).toEqual(["p", "  s1", "  s2", "x"]);
    expect(view.lanes[0]?.groups.get("p:backlog")).toEqual({ count: 2, folded: false });
  });

  test("folding one lane's group leaves the same parent's other lane alone", () => {
    const mixed = [
      bead("p"),
      bead("s-back", { parent: "p" }),
      progress("s-prog", { parent: "p" }),
      progress("s-prog2", { parent: "p" }),
    ];
    const view = buildBoard(mixed, opts(), null, { "p:progress": true });
    expect(shown(view, 0)).toEqual(["p", "  s-back"]);
    expect(shown(view, 1)).toEqual(["[hdr p]"]);
    expect(view.lanes[1]?.groups.get("p:progress")).toEqual({ count: 2, folded: true });
    const open = buildBoard(mixed, opts());
    expect(shown(open, 1)).toEqual(["[hdr p]", "  s-prog", "  s-prog2"]);
  });

  test("a parent with no subtasks in the lane has no group, so no chevron", () => {
    const view = buildBoard([bead("lone"), bead("p"), bead("s", { parent: "p" })], opts());
    expect(view.lanes[0]?.groups.has("lone:backlog")).toBe(false);
    expect([...(view.lanes[0]?.groups.keys() ?? [])]).toEqual(["p:backlog"]);
  });

  test("lane counts under a filter still include folded subtasks", () => {
    const view = buildBoard(beads, opts(), { match: () => true, widen: false }, { "p:backlog": true });
    expect(view.lanes[0]?.items).toHaveLength(4);
    expect(view.lanes[0]?.visible).toHaveLength(2);
  });

  test("foldRows works on bare rows", () => {
    const rows = buildBoard(beads, opts()).lanes[0]?.rows ?? [];
    expect(foldRows(rows, { "p:backlog": true }).visible.map(label)).toEqual(["p", "x"]);
    expect(foldRows(rows, {}).visible.map(label)).toEqual(["p", "  s1", "  s2", "x"]);
  });

  test("a drop slot maps from the full rows to the shown ones", () => {
    const view = buildBoard(beads, opts(), null, { "p:backlog": true });
    const lv = view.lanes[0];
    if (!lv) throw new Error("no lane");
    // Before s2 (a hidden subtask of p) sits, shown, before x.
    const at = slotRowIndex(lv.rows, 2, "p");
    expect(visibleSlot(lv.rows, lv.visible, at)).toBe(1);
    expect(visibleSlot(lv.rows, lv.visible, lv.rows.length)).toBe(lv.visible.length);
  });
});

describe("focus stops", () => {
  // Lane 1 (in progress): a header for the parent p (in Backlog), its two subtasks, then plain z.
  const beads = [
    bead("p"),
    progress("s1", { parent: "p", priority: 1 }),
    progress("s2", { parent: "p", priority: 2 }),
    progress("z", { priority: 4 }),
    progress("q", { priority: 0 }),
    progress("q1", { parent: "q", priority: 0 }),
  ];
  const open = () => buildBoard(beads, opts());
  const folded = () => buildBoard(beads, opts(), null, { "p:progress": true, "q:progress": true });

  test("stops are the shown rows: cards by bead id, headers by key", () => {
    expect(open().lanes[1]?.stops).toEqual(["q", "q1", "hdr:p:progress", "s1", "s2", "z"]);
    expect(folded().lanes[1]?.stops).toEqual(["q", "hdr:p:progress", "z"]);
  });

  test("j and k walk the shown rows and land on headers; gg and G reach the ends", () => {
    const view = folded();
    expect(moveWithinLane(view, "q", "down")).toBe("hdr:p:progress");
    expect(moveWithinLane(view, "hdr:p:progress", "down")).toBe("z");
    expect(moveWithinLane(view, "z", "up")).toBe("hdr:p:progress");
    expect(moveWithinLane(view, "z", "first")).toBe("q");
    expect(moveWithinLane(view, "q", "last")).toBe("z");
    expect(moveWithinLane(view, "z", "down")).toBe("z");
    expect(moveWithinLane(open(), "hdr:p:progress", "down")).toBe("s1");
  });

  test("findStop does not see a card that is folded away", () => {
    expect(findStop(open(), "s1")).toEqual([1, 3]);
    expect(findStop(folded(), "s1")).toBeNull();
    expect(findStop(folded(), "hdr:p:progress")).toEqual([1, 1]);
  });

  test("groupHead names the head of a subtask, shown or folded away", () => {
    for (const view of [open(), folded()]) {
      expect(groupHead(view, "s1")).toBe("hdr:p:progress");
      expect(groupHead(view, "q1")).toBe("q");
    }
    expect(groupHead(folded(), "z")).toBeNull(); // not a subtask
    expect(groupHead(folded(), "q")).toBeNull(); // a head itself
    expect(groupHead(folded(), "hdr:p:progress")).toBeNull();
    expect(groupHead(folded(), "nope")).toBeNull();
  });

  test("a focused subtask that gets folded falls back to its head", () => {
    const rule = boardFocusRule(folded(), true);
    expect(settle("s2", [1, 4], rule)).toEqual({ key: "hdr:p:progress", last: [1, 4] });
    // The position fallback is the second choice: the stop now at the old spot.
    expect(settle("gone", [1, 2], rule).key).toBe("z");
    expect(settle("gone", null, rule).key).toBe("p");
  });

  test("the board's focus stays put on a shown stop, while nothing is focused, and until it is ready", () => {
    expect(settle("q1", null, boardFocusRule(open(), true))).toEqual({ key: "q1", last: [1, 1] });
    expect(settle(null, [1, 1], boardFocusRule(open(), true))).toEqual({ key: null, last: [1, 1] });
    // Not loaded yet, or the modal is showing a bead the board does not have.
    expect(settle("gone", [1, 1], boardFocusRule(open(), false)).key).toBe("gone");
  });

  test("groupAt finds the group under a parent card, header or subtask, and only those", () => {
    const view = open();
    expect(groupAt(view, "q")).toEqual({ lane: 1, group: "q:progress" });
    expect(groupAt(view, "q1")).toEqual({ lane: 1, group: "q:progress" });
    expect(groupAt(view, "hdr:p:progress")).toEqual({ lane: 1, group: "p:progress" });
    expect(groupAt(view, "s2")).toEqual({ lane: 1, group: "p:progress" });
    expect(groupAt(view, "z")).toBeNull();
    expect(groupAt(view, null)).toBeNull();
  });

  test("headStop finds the parent card or the header", () => {
    const view = open();
    const lv = view.lanes[1];
    if (!lv) throw new Error("no lane");
    expect(headStop(lv, "q:progress")).toBe("q");
    expect(headStop(lv, "p:progress")).toBe("hdr:p:progress");
    expect(headStop(lv, "nope:progress")).toBeNull();
  });

  test("headerParent reads a header key and ignores bead ids", () => {
    expect(headerParent("hdr:proj-ao8.26:progress")).toBe("proj-ao8.26");
    expect(headerParent("proj-ao8.26")).toBeNull();
    expect(headerParent("hdr:x")).toBeNull();
  });
});
