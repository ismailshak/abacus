import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import type { Bead } from "../src/shared/types.ts";
import { bucketTag, epicOf, firstName, shortTitle } from "../src/ui/lib/bead-info.ts";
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
import { bead } from "./support/fakes.ts";

const NOW = Date.parse("2026-11-17T12:00:00Z");
const LANES = DEFAULT_CONFIG.board.lanes;
const opts = (over: Partial<ReturnType<typeof boardOptions>> = {}) => ({
  ...boardOptions(DEFAULT_CONFIG, false, NOW),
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

  test("bucket tag uses friendly names and counts extras", () => {
    const config = { buckets: { prefix: "b-", names: { "b-work": "Work" } } };
    expect(bucketTag({ labels: ["b-work"] }, config)).toEqual({ name: "Work", extra: 0, all: ["Work"] });
    expect(bucketTag({ labels: ["b-home", "b-work", "x"] }, config)).toEqual({
      name: "b-home",
      extra: 1,
      all: ["b-home", "Work"],
    });
    expect(bucketTag({ labels: ["x"] }, config)).toBeNull();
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
