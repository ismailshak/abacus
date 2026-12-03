import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import type { Bead } from "../src/shared/types.ts";
import { bucketTag, epicColorKey, epicOf, firstName, shortTitle } from "../src/ui/lib/bead-info.ts";
import {
  blockersOf,
  boardOptions,
  buildBoard,
  dropIndex,
  findCard,
  inDoneWindow,
  isDeferred,
  laneIndexFor,
  moveWithinLane,
  neighbourLane,
  refocusAfter,
  type BoardView,
} from "../src/ui/lib/board.ts";
import { nestParent, slotRowIndex, type LaneRow } from "../src/ui/lib/nesting.ts";
import { bead, ID_BUCKETS, LABEL_BUCKETS } from "./support/fakes.ts";

const NOW = Date.parse("2026-11-17T12:00:00Z");
/** Four lanes, with a Review lane a user would add themselves; the defaults have none. */
const LANES = [
  ...DEFAULT_CONFIG.board.lanes.slice(0, 2),
  { key: "review", name: "Review", statuses: ["review"], write: "review", sort: "priority" as const },
  ...DEFAULT_CONFIG.board.lanes.slice(2),
];
/** Board options pinned here, not read from the defaults, so changing a default breaks nothing. */
const opts = (over: Partial<ReturnType<typeof boardOptions>> = {}) => ({
  ...boardOptions(
    { ...DEFAULT_CONFIG, board: { ...DEFAULT_CONFIG.board, lanes: LANES, doneWindowDays: 7, showEpicCards: false } },
    false,
    NOW,
  ),
  ...over,
});
const ids = (view: BoardView, lane: number) => view.lanes[lane]?.items.map((b) => b.id);
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

describe("lane membership", () => {
  test("first lane listing the status, else the first lane", () => {
    expect(laneIndexFor("open", LANES)).toBe(0);
    expect(laneIndexFor("blocked", LANES)).toBe(0);
    expect(laneIndexFor("in_progress", LANES)).toBe(1);
    expect(laneIndexFor("review", LANES)).toBe(2);
    expect(laneIndexFor("closed", LANES)).toBe(3);
    expect(laneIndexFor("pinned", LANES)).toBe(0);
  });

  test("buckets beads into lanes and leaves epics out", () => {
    const view = buildBoard(
      [
        bead("a"),
        bead("b", { status: "in_progress" }),
        bead("c", { status: "review" }),
        bead("d", { status: "closed", closed_at: daysAgo(1) }),
        bead("e", { status: "blocked" }),
        bead("epic", { issue_type: "epic" }),
      ],
      opts(),
    );
    expect(view.lanes.map((l) => l.lane.key)).toEqual(["backlog", "progress", "review", "done"]);
    expect(ids(view, 0)?.sort()).toEqual(["a", "e"]);
    expect(ids(view, 1)).toEqual(["b"]);
    expect(ids(view, 2)).toEqual(["c"]);
    expect(ids(view, 3)).toEqual(["d"]);
    expect(view.doneLane).toBe(3);
  });

  test("showEpicCards puts epics on the board", () => {
    const view = buildBoard([bead("epic", { issue_type: "epic" })], opts({ showEpicCards: true }));
    expect(ids(view, 0)).toEqual(["epic"]);
  });
});

describe("done window", () => {
  test("only beads closed within doneWindowDays", () => {
    expect(inDoneWindow({ closed_at: daysAgo(6.9) }, 7, NOW)).toBe(true);
    expect(inDoneWindow({ closed_at: daysAgo(7.1) }, 7, NOW)).toBe(false);
    expect(inDoneWindow({ closed_at: null }, 7, NOW)).toBe(false);
    const view = buildBoard(
      [
        bead("new", { status: "closed", closed_at: daysAgo(1) }),
        bead("old", { status: "closed", closed_at: daysAgo(30) }),
      ],
      opts(),
    );
    expect(ids(view, 3)).toEqual(["new"]);
  });

  test("Done sorts most recently closed first", () => {
    const view = buildBoard(
      [
        bead("x", { status: "closed", closed_at: daysAgo(3) }),
        bead("y", { status: "closed", closed_at: daysAgo(1) }),
        bead("z", { status: "closed", closed_at: daysAgo(2) }),
      ],
      opts(),
    );
    expect(ids(view, 3)).toEqual(["y", "z", "x"]);
  });
});

describe("sorting", () => {
  test("backlog: priority, then due date (none last), then oldest", () => {
    const view = buildBoard(
      [
        bead("p3", { priority: 3 }),
        bead("p1-nodue-old", { priority: 1, created_at: "2026-01-01T00:00:00Z" }),
        bead("p1-nodue-new", { priority: 1, created_at: "2026-06-01T00:00:00Z" }),
        bead("p1-due-late", { priority: 1, due_at: "2026-12-20T05:00:00Z" }),
        bead("p1-due-soon", { priority: 1, due_at: "2026-11-20T05:00:00Z" }),
        bead("p0", { priority: 0 }),
      ],
      opts(),
    );
    expect(ids(view, 0)).toEqual(["p0", "p1-due-soon", "p1-due-late", "p1-nodue-old", "p1-nodue-new", "p3"]);
  });

  test("in progress: oldest started first", () => {
    const view = buildBoard(
      [
        bead("late", { status: "in_progress", started_at: "2026-11-10T00:00:00Z", created_at: "2026-01-01T00:00:00Z" }),
        bead("early", {
          status: "in_progress",
          started_at: "2026-11-01T00:00:00Z",
          created_at: "2026-10-01T00:00:00Z",
        }),
      ],
      opts(),
    );
    expect(ids(view, 1)).toEqual(["early", "late"]);
  });
});

describe("deferred", () => {
  test("status deferred or a future defer date; never when closed", () => {
    expect(isDeferred({ status: "deferred", defer_until: null }, NOW)).toBe(true);
    expect(isDeferred({ status: "open", defer_until: "2026-12-01T05:00:00Z" }, NOW)).toBe(true);
    expect(isDeferred({ status: "open", defer_until: "2026-11-01T05:00:00Z" }, NOW)).toBe(false);
    expect(isDeferred({ status: "closed", defer_until: "2026-12-01T05:00:00Z" }, NOW)).toBe(false);
  });

  test("hidden by default with a count; shown pinned to the top of Backlog", () => {
    const beads = [
      bead("ready", { priority: 0 }),
      bead("later", { status: "deferred", priority: 3, defer_until: "2026-12-10T05:00:00Z" }),
      bead("sooner", { priority: 4, defer_until: "2026-11-30T05:00:00Z" }),
    ];
    const hidden = buildBoard(beads, opts());
    expect(ids(hidden, 0)).toEqual(["ready"]);
    expect(hidden.deferredCount).toBe(2);
    expect(hidden.deferredLane).toBe(0);

    const shown = buildBoard(beads, opts({ showDeferred: true }));
    expect(ids(shown, 0)).toEqual(["sooner", "later", "ready"]);
    expect(shown.deferredCount).toBe(2);
  });
});

describe("blocked", () => {
  test("open blocks dependencies or blocked status", () => {
    const blocker = bead("blocker");
    const done = bead("done", { status: "closed" });
    const byId = new Map<string, Bead>([
      ["blocker", blocker],
      ["done", done],
    ]);
    const b1 = bead("b1", { dependencies: [{ depends_on_id: "blocker", type: "blocks" }] });
    const b2 = bead("b2", { dependencies: [{ depends_on_id: "done", type: "blocks" }] });
    const b3 = bead("b3", { status: "blocked" });
    expect(blockersOf(b1, byId)).toEqual({ blocked: true, by: ["blocker"] });
    expect(blockersOf(b2, byId)).toEqual({ blocked: false, by: [] });
    expect(blockersOf(b3, byId)).toEqual({ blocked: true, by: [] });
  });
});

describe("drop position", () => {
  test("where a moved card lands in the target lane's order", () => {
    const view = buildBoard(
      [
        bead("o1", { priority: 1 }),
        bead("o3", { priority: 3 }),
        bead("r1", { status: "review", priority: 1 }),
        bead("r3", { status: "review", priority: 3 }),
        bead("d", { status: "closed", closed_at: daysAgo(1) }),
      ],
      opts(),
    );
    const moving = bead("m", { priority: 2 });
    expect(dropIndex(view, moving, 2, NOW)).toBe(1); // between r1 and r3
    expect(dropIndex(view, moving, 3, NOW)).toBe(0); // just closed: newest first
    expect(dropIndex(view, moving, 1, NOW)).toBe(0); // empty lane
  });
});

describe("focus movement", () => {
  const view = buildBoard(
    [
      bead("a", { priority: 0 }),
      bead("b", { priority: 1 }),
      bead("c", { priority: 2 }),
      bead("r", { status: "review" }),
    ],
    opts(),
  );

  test("within a lane, clamped at the ends", () => {
    expect(moveWithinLane(view, "a", "down")).toBe("b");
    expect(moveWithinLane(view, "c", "down")).toBe("c");
    expect(moveWithinLane(view, "a", "up")).toBe("a");
    expect(moveWithinLane(view, "b", "first")).toBe("a");
    expect(moveWithinLane(view, "a", "last")).toBe("c");
    expect(moveWithinLane(view, null, "down")).toBe("a");
  });

  test("neighbour lanes skip empty ones", () => {
    expect(neighbourLane(view, 0, 1)).toBe(2);
    expect(neighbourLane(view, 2, -1)).toBe(0);
    expect(neighbourLane(view, 2, 1)).toBe(-1);
  });

  test("refocus takes the card now at the old position", () => {
    expect(findCard(view, "c")).toEqual([0, 2]);
    expect(refocusAfter(view, [0, 1])).toBe("b");
    expect(refocusAfter(view, [0, 9])).toBe("c");
    expect(refocusAfter(view, [1, 0])).toBe("a");
  });
});

describe("bead info", () => {
  test("nearest epic up the parent chain, cycle safe", () => {
    const epic = bead("e", { issue_type: "epic", title: "[SRENG-12] Ship it" });
    const mid = bead("m", { parent: "e" });
    const leaf = bead("l", { parent: "m" });
    const loop1 = bead("x", { parent: "y" });
    const loop2 = bead("y", { parent: "x" });
    const byId = new Map([epic, mid, leaf, loop1, loop2].map((b) => [b.id, b]));
    expect(epicOf(leaf, byId)?.id).toBe("e");
    expect(epicOf(loop1, byId)).toBeNull();
    expect(shortTitle(epic.title)).toBe("Ship it");
  });

  test("epic colour key is the title without its tracker key, or the id", () => {
    const epic = { id: "abacus-7", title: "[SRENG-12] Ship it" };
    expect(epicColorKey(epic, "title")).toBe("Ship it");
    expect(epicColorKey({ ...epic, title: "[SRENG-99] Ship it" }, "title")).toBe("Ship it");
    expect(epicColorKey(epic, "id")).toBe("abacus-7");
  });

  test("bucket tag uses friendly names and counts extras", () => {
    const config = { buckets: { ...LABEL_BUCKETS, names: { "b-work": "Work" } } };
    expect(bucketTag({ id: "t-1", labels: ["b-work"] }, config)).toEqual({ name: "Work", extra: 0, all: ["Work"] });
    expect(bucketTag({ id: "t-1", labels: ["b-home", "b-work", "x"] }, config)).toEqual({
      name: "b-home",
      extra: 1,
      all: ["b-home", "Work"],
    });
    expect(bucketTag({ id: "t-1", labels: ["x"] }, config)).toBeNull();
  });

  test("bucket tag from the id", () => {
    const idConfig = { buckets: ID_BUCKETS };
    expect(bucketTag({ id: "transit-P4_1", labels: ["b-x"] }, idConfig)).toEqual({
      name: "Transit",
      extra: 0,
      all: ["Transit"],
    });
    expect(bucketTag({ id: "home-lab-1", labels: [] }, idConfig)?.name).toBe("home-lab");
    expect(bucketTag({ id: "nohyphen", labels: [] }, idConfig)).toBeNull();
  });
});

describe("filtered board", () => {
  const only =
    (...keep: string[]) =>
    (b: Bead) =>
      keep.includes(b.id);

  test("lanes keep the matches as items and count everything in scope as total", () => {
    const view = buildBoard([bead("a"), bead("b"), bead("c", { status: "in_progress" })], opts(), {
      match: only("a"),
      widen: false,
    });
    expect(ids(view, 0)).toEqual(["a"]);
    expect(view.lanes[0]?.total).toBe(2);
    expect(ids(view, 1)).toEqual([]);
    expect(view.lanes[1]?.total).toBe(1);
  });

  test("a search widens past the Done window and the deferred toggle; a plain filter does not", () => {
    const beads = [
      bead("old", { status: "closed", closed_at: daysAgo(30) }),
      bead("later", { status: "deferred" }),
      bead("now"),
    ];
    const all = () => true;
    const searched = buildBoard(beads, opts(), { match: all, widen: true });
    expect(ids(searched, 3)).toEqual(["old"]);
    expect(ids(searched, 0)?.sort()).toEqual(["later", "now"]);
    const filtered = buildBoard(beads, opts(), { match: all, widen: false });
    expect(ids(filtered, 3)).toEqual([]);
    expect(ids(filtered, 0)).toEqual(["now"]);
    expect(filtered.deferredCount).toBe(1);
  });

  test("the deferred count only includes matching beads", () => {
    const beads = [bead("x", { status: "deferred" }), bead("y", { status: "deferred" })];
    expect(buildBoard(beads, opts(), { match: only("x"), widen: false }).deferredCount).toBe(1);
  });
});

describe("firstName", () => {
  test("takes the first whitespace-separated token", () => {
    expect(firstName("Ankit")).toBe("Ankit");
    expect(firstName("Ankit Rao")).toBe("Ankit");
    expect(firstName("  Ankit   Rao ")).toBe("Ankit");
    expect(firstName("")).toBe("");
  });
});

describe("subtask nesting", () => {
  /** A lane's rows as short strings: "id", "  sub" for a nested card, "[hdr parent]" for a header. */
  const shape = (view: BoardView, lane: number) =>
    view.lanes[lane]?.rows.map((r) =>
      r.kind === "header" ? `[hdr ${r.parentId}]` : r.sub ? `  ${r.bead.id}` : r.bead.id,
    );

  test("subtasks follow their parent in sort order, whatever their own priority", () => {
    const view = buildBoard(
      [
        bead("p", { priority: 2 }),
        bead("s2", { parent: "p", priority: 3 }),
        bead("s1", { parent: "p", priority: 0 }),
        bead("other", { priority: 1 }),
        bead("late", { priority: 4 }),
      ],
      opts(),
    );
    // "other" (P1) sorts before the group; s1 (P0) does not pull the group ahead of it.
    expect(shape(view, 0)).toEqual(["other", "p", "  s1", "  s2", "late"]);
    expect(ids(view, 0)).toEqual(["other", "p", "s1", "s2", "late"]);
  });

  test("a subtask in another lane gets a header at its highest-sorted subtask's spot", () => {
    const view = buildBoard(
      [
        bead("p", { priority: 2 }),
        bead("a", { priority: 0, status: "in_progress" }),
        bead("s-low", { parent: "p", status: "in_progress", priority: 3 }),
        bead("s-high", { parent: "p", status: "in_progress", priority: 1 }),
        bead("z", { status: "in_progress", priority: 4 }),
      ],
      opts(),
    );
    expect(shape(view, 0)).toEqual(["p"]);
    expect(shape(view, 1)).toEqual(["a", "[hdr p]", "  s-high", "  s-low", "z"]);
    expect(view.lanes[1]?.rows[1]).toMatchObject({ key: "hdr:p:progress", group: "p:progress", laneKey: "progress" });
    // Headers are not cards: counts and navigation see cards only.
    expect(view.lanes[1]?.total).toBe(4);
    expect(ids(view, 1)).toEqual(["a", "s-high", "s-low", "z"]);
  });

  test("rows carry the group of a parent that has subtasks in the lane and of its subtasks", () => {
    const view = buildBoard([bead("p"), bead("s", { parent: "p" }), bead("x")], opts());
    const groups = view.lanes[0]?.rows.map((r) => (r.kind === "card" ? r.group : "hdr"));
    expect(groups).toEqual(["p:backlog", "p:backlog", null]);
  });

  test("epic children are never grouped", () => {
    const view = buildBoard(
      [bead("e", { issue_type: "epic" }), bead("c1", { parent: "e" }), bead("c2", { parent: "e", status: "review" })],
      opts({ showEpicCards: true }),
    );
    for (const lane of [0, 2]) expect(view.lanes[lane]?.rows.every((r) => r.kind === "card" && !r.sub)).toBe(true);
  });

  test("one level only: a subtask's own children are flat cards", () => {
    const beads = [bead("p"), bead("s", { parent: "p" }), bead("g", { parent: "s", priority: 0 })];
    const byId = new Map(beads.map((b) => [b.id, b]));
    expect(nestParent(beads[1] as Bead, byId)?.id).toBe("p");
    expect(nestParent(beads[2] as Bead, byId)).toBeNull();
    const view = buildBoard(beads, opts());
    expect(shape(view, 0)).toEqual(["g", "p", "  s"]);
  });

  test("a task under a task under an epic still nests under the task", () => {
    const beads = [bead("e", { issue_type: "epic" }), bead("t", { parent: "e" }), bead("s", { parent: "t" })];
    expect(nestParent(beads[2] as Bead, new Map(beads.map((b) => [b.id, b])))?.id).toBe("t");
  });

  test("a parent that is not on the board (closed out of the window, hidden) still gets a header", () => {
    const view = buildBoard(
      [
        bead("old", { status: "closed", closed_at: daysAgo(30) }),
        bead("s", { parent: "old" }),
        bead("d", { status: "deferred" }),
        bead("ds", { parent: "d" }),
      ],
      opts(),
    );
    expect(shape(view, 0)).toEqual(["[hdr d]", "  ds", "[hdr old]", "  s"]);
  });

  test("a filter that drops the parent keeps its visible subtasks under a header", () => {
    const beads = [bead("p"), bead("s1", { parent: "p" }), bead("s2", { parent: "p" })];
    const view = buildBoard(beads, opts(), { match: (b) => b.id !== "p", widen: false });
    expect(shape(view, 0)).toEqual(["[hdr p]", "  s1", "  s2"]);
    expect(view.lanes[0]?.total).toBe(3);
    const both = buildBoard(beads, opts(), { match: (b) => b.id !== "s1", widen: false });
    expect(shape(both, 0)).toEqual(["p", "  s2"]);
  });

  test("a dangling parent id is a plain card", () => {
    const view = buildBoard([bead("s", { parent: "gone" })], opts());
    expect(shape(view, 0)).toEqual(["s"]);
  });

  test("navigation walks cards in visual order", () => {
    const view = buildBoard(
      [bead("p", { priority: 2 }), bead("s", { parent: "p", priority: 0 }), bead("o", { priority: 1 })],
      opts(),
      null,
      { "p:backlog": false }, // Backlog groups start folded
    );
    expect(ids(view, 0)).toEqual(["o", "p", "s"]);
    expect(moveWithinLane(view, "p", "down")).toBe("s");
    expect(moveWithinLane(view, "s", "up")).toBe("p");
  });
});

describe("drop position with groups", () => {
  const rows = (view: BoardView, lane: number): LaneRow[] => view.lanes[lane]?.rows ?? [];
  const progress = (id: string, over: Partial<Bead> = {}) =>
    bead(id, { status: "in_progress", started_at: "2026-11-10T00:00:00Z", ...over });

  test("into a lane with the parent: after the parent, in sort order among its subtasks", () => {
    const view = buildBoard(
      [
        bead("p", { priority: 1, status: "review" }),
        bead("a", { parent: "p", priority: 1, status: "review" }),
        bead("c", { parent: "p", priority: 3, status: "review" }),
        bead("x", { priority: 3, status: "review" }),
      ],
      opts(),
    );
    expect(ids(view, 2)).toEqual(["p", "a", "c", "x"]);
    const mid = bead("m", { parent: "p", priority: 2 });
    expect(dropIndex(view, mid, 2, NOW)).toBe(2); // between a and c
    const high = bead("h", { parent: "p", priority: 0 });
    expect(dropIndex(view, high, 2, NOW)).toBe(1); // first subtask, right after p
    const last = bead("l", { parent: "p", priority: 4 });
    expect(dropIndex(view, last, 2, NOW)).toBe(3); // end of the group, before x
    // A plain card that sorts into the middle of the group goes after the whole group.
    const plain = bead("n", { priority: 2 });
    expect(dropIndex(view, plain, 2, NOW)).toBe(3);
  });

  test("a parent dropped into a lane holding its subtasks lands ahead of them", () => {
    const p = bead("p", { priority: 2 });
    const view = buildBoard(
      [
        p,
        progress("s1", { parent: "p", priority: 1 }),
        progress("s2", { parent: "p", priority: 3 }),
        progress("z", { priority: 4 }),
      ],
      opts(),
    );
    expect(rows(view, 1).map((r) => (r.kind === "header" ? "hdr" : r.bead.id))).toEqual(["hdr", "s1", "s2", "z"]);
    // p (P2) sorts after s1 (P1) in the flat order, but its subtasks follow it, so it takes the header's spot.
    expect(dropIndex(view, p, 1, NOW)).toBe(0);
  });

  test("the slot stays outside a header group the dragged card does not join", () => {
    const view = buildBoard(
      [
        bead("p", { priority: 2 }),
        progress("a", { priority: 0 }),
        progress("s1", { parent: "p", priority: 2 }),
        progress("s2", { parent: "p", priority: 3 }),
        progress("z", { priority: 4 }),
      ],
      opts(),
    );
    const r = rows(view, 1);
    expect(r.map((x) => (x.kind === "header" ? "hdr" : x.bead.id))).toEqual(["a", "hdr", "s1", "s2", "z"]);
    // A plain card landing at the top of the group goes before the header...
    expect(slotRowIndex(r, 1, null)).toBe(1);
    // ...but a sibling subtask goes inside it, after the header.
    expect(slotRowIndex(r, 1, "p")).toBe(2);
    expect(slotRowIndex(r, 2, "p")).toBe(3);
    expect(slotRowIndex(r, 4, null)).toBe(5);
    // End to end: a P1 plain card sorts between a and the group, a P2 sibling (moved cards start now, so it sorts after s1) between s1 and s2.
    expect(dropIndex(view, bead("n", { priority: 1 }), 1, NOW)).toBe(1);
    expect(dropIndex(view, bead("m", { parent: "p", priority: 2 }), 1, NOW)).toBe(2);
  });

  test("a subtask dropped into a lane with no group yet keeps its place in the sort", () => {
    const view = buildBoard([bead("p"), progress("a", { priority: 0 })], opts());
    const sub = bead("s", { parent: "p", priority: 2 });
    expect(dropIndex(view, sub, 1, NOW)).toBe(1);
    expect(slotRowIndex(rows(view, 1), 1, "p")).toBe(1);
  });
});
