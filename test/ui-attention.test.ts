import { describe, expect, test } from "bun:test";
import {
  ATTENTION_COLUMNS,
  anythingDue,
  attentionColumns,
  attentionRow,
  attentionTooltip,
  selectDueSoon,
  selectOverdue,
  selectStale,
  selectWaiting,
  waitingKey,
  type AttentionColumnDef,
  type AttentionInput,
} from "../src/ui/lib/attention.ts";
import { firstFocus, moveAcross, moveInColumn, refocus, type DrawerCols } from "../src/ui/lib/attention-nav.ts";
import type { Bead } from "../src/shared/types.ts";
import { bead } from "./support/fakes.ts";

/** Tue 17 Nov 2026, early afternoon local time. Dates below are local, as bd's due dates are. */
const NOW = new Date(2026, 10, 17, 14, 30).getTime();
/** An ISO instant on local day `day` of November 2026 (hour is local; due dates sit at local midnight). */
const nov = (day: number, hour = 0): string => new Date(2026, 10, day, hour).toISOString();

function input(beads: Bead[], over: Partial<AttentionInput> = {}): AttentionInput {
  return {
    beads,
    byId: new Map(beads.map((b) => [b.id, b])),
    now: NOW,
    me: "me",
    settings: { dueSoonDays: 7, staleActiveDays: 7, staleOpenDays: 30, dockBadge: true },
    ...over,
  };
}
const ids = (rows: { id: string }[]): string[] => rows.map((r) => r.id);

describe("attention columns", () => {
  test("four columns, left to right, each with a heading, a summary word and an empty line", () => {
    expect(ATTENTION_COLUMNS.map((c) => c.kind)).toEqual(["overdue", "dueSoon", "waiting", "stale"]);
    for (const c of ATTENTION_COLUMNS) {
      expect(c.label).not.toBe("");
      expect(c.summary).not.toBe("");
      expect(c.empty).not.toBe("");
    }
    expect(new Set(ATTENTION_COLUMNS.map((c) => c.label)).size).toBe(ATTENTION_COLUMNS.length);
  });

  test("attentionColumns runs each column's selector and drops the selector from the result", () => {
    const b = bead("w-1");
    const defs: AttentionColumnDef[] = ATTENTION_COLUMNS.map((c) => ({
      ...c,
      select: (i) =>
        c.kind === "stale" ? [...i.beads].map((x) => attentionRow(x, i.byId, { text: "12d idle", tone: "plain" })) : [],
    }));
    const cols = attentionColumns(input([b]), defs);
    expect(cols.map((c) => c.rows.length)).toEqual([0, 0, 0, 1]);
    expect(cols[3]).not.toHaveProperty("select");
    expect(cols[3]?.label).toBe(ATTENTION_COLUMNS[3]?.label);
  });
});

describe("attentionColumns with a one-shot iterable (the store's Map.values())", () => {
  test("every column sees all the beads, not just the first", () => {
    const beads = [
      bead("w-late", { due_at: nov(10) }),
      bead("w-1dz", { labels: ["b-sre-internal", "waiting:george"], updated_at: nov(17, 9) }),
      bead("w-giu.1.3", { labels: ["b-reposite", "waiting:ryan"], updated_at: nov(17, 9) }),
    ];
    const map = new Map(beads.map((b) => [b.id, b]));
    const cols = attentionColumns(input(beads, { beads: map.values() }));
    const waiting = cols.find((c) => c.kind === "waiting");
    expect(waiting?.rows.map((r) => [r.id, r.person])).toEqual([
      ["w-1dz", "George"],
      ["w-giu.1.3", "Ryan"],
    ]);
    expect(ids(cols.find((c) => c.kind === "overdue")?.rows ?? [])).toEqual(["w-late"]);
  });
});

describe("attentionRow", () => {
  const epic = bead("w-e", { issue_type: "epic", title: "[SRENG-12] Big Picture" });
  const parent = bead("w-p", { parent: "w-e", issue_type: "feature" });
  const child = bead("w-c", { parent: "w-p", title: "Draw the drawer", issue_type: "bug" });
  const byId = new Map([epic, parent, child].map((b) => [b.id, b]));

  test("takes the id, title, type and nearest epic (tracker key dropped)", () => {
    const row = attentionRow(child, byId, { text: "3d late", tone: "overdue", detail: "Due 14 Nov" });
    expect(row).toEqual({
      key: "w-c",
      id: "w-c",
      title: "Draw the drawer",
      type: "bug",
      epic: { id: "w-e", title: "Big Picture" },
      measure: { text: "3d late", tone: "overdue", detail: "Due 14 Nov" },
    });
  });

  test("has no epic outside one, and a person only when given", () => {
    const row = attentionRow(bead("w-x"), byId, { text: "5d", tone: "plain" }, "Ankit");
    expect(row.epic).toBeNull();
    expect(row.person).toBe("Ankit");
    expect(row.key).not.toBe("w-x");
    expect(attentionRow(bead("w-y"), byId, { text: "5d", tone: "plain" })).not.toHaveProperty("person");
  });

  test("the tooltip has the id and full title, then the epic and the measure detail", () => {
    const row = attentionRow(child, byId, { text: "3d late", tone: "overdue", detail: "Due 14 Nov" });
    const lines = attentionTooltip(row).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("w-c");
    expect(lines[0]).toContain("Draw the drawer");
    expect(lines[1]).toContain("Big Picture");
    expect(lines[2]).toBe("Due 14 Nov");
    expect(attentionTooltip(attentionRow(bead("w-x"), byId, { text: "1d", tone: "plain" })).split("\n")).toHaveLength(
      1,
    );
  });
});

describe("selectOverdue", () => {
  test("lists open beads due before today, most late first, with Nd late in the danger tone", () => {
    const rows = selectOverdue(
      input([
        bead("w-a", { due_at: nov(14) }),
        bead("w-b", { due_at: nov(1) }),
        bead("w-c", { due_at: nov(16) }),
        bead("w-d", { due_at: nov(10), status: "in_progress" }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-b", "w-d", "w-a", "w-c"]);
    expect(rows.map((r) => r.measure.text)).toEqual(["16d late", "7d late", "3d late", "1d late"]);
    expect(rows.every((r) => r.measure.tone === "overdue")).toBe(true);
    expect(rows[3]?.measure.detail).toContain("1 day");
    expect(rows[3]?.measure.detail).not.toContain("1 days");
    expect(rows[0]?.measure.detail).toContain("16 days");
    expect(rows[3]?.measure.facts).toHaveLength(1);
    expect(rows[3]?.measure.facts?.[0]?.note).toContain("1 day");
    expect(rows[3]?.measure.facts?.[0]?.value).toBe(rows[3]?.measure.detail?.match(/Nov \d+/)?.[0]);
  });

  test("due today is not overdue, even late in the day", () => {
    const late = new Date(2026, 10, 17, 23, 59).getTime();
    expect(selectOverdue(input([bead("w-a", { due_at: nov(17) })], { now: late }))).toEqual([]);
    const justAfterMidnight = new Date(2026, 10, 18, 0, 1).getTime();
    expect(ids(selectOverdue(input([bead("w-a", { due_at: nov(17) })], { now: justAfterMidnight })))).toEqual(["w-a"]);
  });

  test("closed beads are left out; deferred ones and epics stay in", () => {
    const rows = selectOverdue(
      input([
        bead("w-closed", { due_at: nov(1), status: "closed" }),
        bead("w-def", { due_at: nov(2), status: "deferred" }),
        bead("w-epic", { due_at: nov(3), issue_type: "epic" }),
        bead("w-none"),
      ]),
    );
    expect(ids(rows)).toEqual(["w-def", "w-epic"]);
  });

  test("equal lateness orders by priority, then id", () => {
    const rows = selectOverdue(
      input([
        bead("w-b", { due_at: nov(10), priority: 2 }),
        bead("w-a", { due_at: nov(10), priority: 2 }),
        bead("w-c", { due_at: nov(10), priority: 0 }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-c", "w-a", "w-b"]);
  });
});

describe("selectDueSoon", () => {
  test("lists beads due today through the window, soonest first, in the soon tone", () => {
    const rows = selectDueSoon(
      input([
        bead("w-far", { due_at: nov(24) }),
        bead("w-3", { due_at: nov(20) }),
        bead("w-today", { due_at: nov(17) }),
        bead("w-1", { due_at: nov(18) }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-today", "w-1", "w-3", "w-far"]);
    expect(rows.map((r) => r.measure.text.match(/\d+/)?.[0] ?? "0")).toEqual(["0", "1", "3", "7"]);
    expect(rows.every((r) => r.measure.tone === "soon")).toBe(true);
    expect(rows[0]?.measure.detail?.toLowerCase()).toContain("today");
    expect(rows[2]?.measure.detail).toContain("3 days");
    expect(rows[1]?.measure.detail).toContain("1 day");
    expect(rows[1]?.measure.detail).not.toContain("1 days");
    expect(rows[0]?.measure.facts?.[0]).not.toHaveProperty("note");
    expect(rows[2]?.measure.facts?.[0]?.note).toContain("3 days");
  });

  test("the window is inclusive of its last day and exclusive beyond it", () => {
    const beads = [bead("w-edge", { due_at: nov(24) }), bead("w-out", { due_at: nov(25) })];
    expect(ids(selectDueSoon(input(beads)))).toEqual(["w-edge"]);
    expect(
      ids(
        selectDueSoon(
          input(beads, { settings: { dueSoonDays: 8, staleActiveDays: 7, staleOpenDays: 30, dockBadge: true } }),
        ),
      ),
    ).toEqual(["w-edge", "w-out"]);
  });

  test("a window of 0 days lists only what is due today", () => {
    const beads = [bead("w-today", { due_at: nov(17) }), bead("w-tomorrow", { due_at: nov(18) })];
    const settings = { dueSoonDays: 0, staleActiveDays: 7, staleOpenDays: 30, dockBadge: true };
    expect(ids(selectDueSoon(input(beads, { settings })))).toEqual(["w-today"]);
  });

  test("never overlaps Overdue; closed beads are left out", () => {
    const beads = [
      bead("w-late", { due_at: nov(16) }),
      bead("w-soon", { due_at: nov(18) }),
      bead("w-done", { due_at: nov(18), status: "closed" }),
    ];
    expect(ids(selectDueSoon(input(beads)))).toEqual(["w-soon"]);
    expect(ids(selectOverdue(input(beads)))).toEqual(["w-late"]);
  });

  test("epics with due dates count", () => {
    expect(ids(selectDueSoon(input([bead("w-e", { issue_type: "epic", due_at: nov(19) })])))).toEqual(["w-e"]);
  });
});

describe("anythingDue (whether entering the Big Picture opens the drawer)", () => {
  test("true with an overdue bead or one due within the window", () => {
    expect(anythingDue(input([bead("w-late", { due_at: nov(10) })]))).toBe(true);
    expect(anythingDue(input([bead("w-soon", { due_at: nov(20) })]))).toBe(true);
    expect(anythingDue(input([bead("w-today", { due_at: nov(17) })]))).toBe(true);
  });

  test("false when only Waiting on and Stale have beads, or nothing does", () => {
    const beads = [
      bead("w-wait", { labels: ["waiting:george"], updated_at: nov(17, 9) }),
      bead("w-stale", { status: "in_progress", updated_at: nov(1) }),
      bead("w-far", { due_at: nov(30) }),
      bead("w-done", { due_at: nov(10), status: "closed" }),
    ];
    const cols = attentionColumns(input(beads));
    expect(cols.find((c) => c.kind === "waiting")?.rows.length).toBeGreaterThan(0);
    expect(cols.find((c) => c.kind === "stale")?.rows.length).toBeGreaterThan(0);
    expect(anythingDue(input(beads))).toBe(false);
    expect(anythingDue(input([]))).toBe(false);
  });
});

describe("selectStale", () => {
  test("in_progress and review go stale after 7 days, open after 30; oldest first", () => {
    const rows = selectStale(
      input([
        bead("w-prog", { status: "in_progress", updated_at: nov(9, 12) }),
        bead("w-rev", { status: "review", updated_at: nov(1, 12) }),
        bead("w-open", { updated_at: new Date(2026, 9, 1, 12).toISOString() }),
        bead("w-fresh", { status: "in_progress", updated_at: nov(15, 12) }),
        bead("w-open-fresh", { updated_at: new Date(2026, 9, 25, 12).toISOString() }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-open", "w-rev", "w-prog"]);
    expect(rows.map((r) => r.measure.text.match(/\d+/)?.[0])).toEqual(["47", "16", "8"]);
    expect(rows.every((r) => r.measure.tone === "plain")).toBe(true);
    expect(rows[2]?.measure.detail).toContain("Nov 9");
    expect(rows[2]?.measure.detail).toContain("8 days");
    expect(rows[2]?.measure.facts).toHaveLength(1);
    expect(rows[2]?.measure.facts?.[0]).toMatchObject({ value: "Nov 9" });
  });

  test("exactly at the threshold is stale, one day short is not", () => {
    const beads = [
      bead("w-7", { status: "in_progress", updated_at: nov(10, 23) }),
      bead("w-6", { status: "in_progress", updated_at: nov(11, 1) }),
      bead("w-30", { updated_at: new Date(2026, 9, 18, 8).toISOString() }),
      bead("w-29", { updated_at: new Date(2026, 9, 19, 8).toISOString() }),
    ];
    expect(ids(selectStale(input(beads)))).toEqual(["w-30", "w-7"]);
  });

  test("epics are excluded; their activity shows through their children", () => {
    const beads = [
      bead("w-epic", { issue_type: "epic", updated_at: nov(1, 9) }),
      bead("w-task", { updated_at: new Date(2026, 8, 1, 9).toISOString() }),
    ];
    expect(ids(selectStale(input(beads)))).toEqual(["w-task"]);
  });

  test("thresholds come from settings", () => {
    const beads = [
      bead("w-a", { status: "review", updated_at: nov(15, 12) }),
      bead("w-b", { updated_at: nov(12, 12) }),
    ];
    expect(ids(selectStale(input(beads)))).toEqual([]);
    const settings = { dueSoonDays: 7, staleActiveDays: 2, staleOpenDays: 5, dockBadge: true };
    expect(ids(selectStale(input(beads, { settings })))).toEqual(["w-b", "w-a"]);
  });

  test("closed and deferred beads are excluded, including ones deferred by date; blocked uses the open threshold", () => {
    const old = new Date(2026, 0, 5, 12).toISOString();
    const rows = selectStale(
      input([
        bead("w-closed", { status: "closed", updated_at: old }),
        bead("w-deferred", { status: "deferred", updated_at: old }),
        bead("w-until", { defer_until: nov(30), updated_at: old }),
        bead("w-past-defer", { defer_until: nov(1), updated_at: old }),
        bead("w-blocked", { status: "blocked", updated_at: old }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-blocked", "w-past-defer"]);
  });
});

describe("selectWaiting", () => {
  const waiting = (id: string, labels: string[], over: Partial<Bead> = {}): Bead =>
    bead(id, { labels: ["b-work", ...labels], updated_at: nov(15, 9), ...over });

  test("one row per waiting label, sorted by name, with the capitalised name as the person chip", () => {
    const rows = selectWaiting(
      input([
        waiting("w-1", ["waiting:ryan"]),
        waiting("w-2", ["waiting:george"]),
        waiting("w-3", ["waiting:ann-marie"]),
      ]),
    );
    expect(rows.map((r) => [r.id, r.person])).toEqual([
      ["w-3", "Ann Marie"],
      ["w-2", "George"],
      ["w-1", "Ryan"],
    ]);
  });

  test("a bead with two waiting labels shows once per person, with distinct row keys", () => {
    const rows = selectWaiting(input([waiting("w-1", ["waiting:ryan", "waiting:george"])]));
    expect(rows.map((r) => r.person)).toEqual(["George", "Ryan"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    expect(ids(rows)).toEqual(["w-1", "w-1"]);
  });

  test("within a person, the longest wait comes first", () => {
    const rows = selectWaiting(
      input([
        waiting("w-new", ["waiting:ryan"], { updated_at: nov(16, 9) }),
        waiting("w-old", ["waiting:ryan"], { updated_at: nov(3, 9) }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-old", "w-new"]);
  });

  test("the wait starts at the label-add time when known, else at updated_at", () => {
    const beads = [waiting("w-a", ["waiting:ryan"]), waiting("w-b", ["waiting:george"], { updated_at: nov(16, 9) })];
    const waitingSince = new Map([["w-a", { "waiting:ryan": nov(10, 16) }]]);
    const rows = selectWaiting(input(beads, { waitingSince }));
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.measure]));
    expect(byId["w-a"]?.text).toContain("7");
    expect(byId["w-a"]?.detail).toContain("Ryan");
    expect(byId["w-a"]?.detail).toContain("Nov 10");
    expect(byId["w-b"]?.text).toContain("1");
    expect(byId["w-b"]?.detail).toContain("George");
    expect(byId["w-b"]?.detail).toContain("Nov 16");
    expect(byId["w-a"]?.facts?.[0]?.value).toBe("Ryan");
    expect(byId["w-a"]?.facts?.[1]).toMatchObject({ value: "Nov 10" });
    expect(byId["w-b"]?.facts?.[1]).toMatchObject({ value: "Nov 16" });
    // A known start and an unknown one are told apart.
    expect(byId["w-a"]?.facts?.[1]?.label).not.toBe(byId["w-b"]?.facts?.[1]?.label);
  });

  test("each label has its own start", () => {
    const beads = [waiting("w-1", ["waiting:ryan", "waiting:george"])];
    const waitingSince = new Map([["w-1", { "waiting:ryan": nov(7, 9), "waiting:george": nov(14, 9) }]]);
    const rows = selectWaiting(input(beads, { waitingSince }));
    expect(rows.map((r) => [r.person, r.measure.text])).toEqual([
      ["George", "3d"],
      ["Ryan", "10d"],
    ]);
  });

  test("a wait that began today reads 'today'; a start in the future never goes negative", () => {
    const rows = selectWaiting(
      input([
        waiting("w-1", ["waiting:ryan"], { updated_at: nov(17, 9) }),
        waiting("w-2", ["waiting:ryan"], { updated_at: nov(19, 9) }),
      ]),
    );
    expect(rows[0]?.measure.text).toBe(rows[1]?.measure.text ?? "");
    expect(rows[0]?.measure.text).not.toMatch(/\d/);
  });

  test("closed beads and non-waiting labels are ignored", () => {
    const rows = selectWaiting(
      input([
        waiting("w-closed", ["waiting:ryan"], { status: "closed" }),
        waiting("w-other", ["blocked-on-ryan", "waiting:"]),
        waiting("w-ok", ["waiting:ryan"], { status: "in_progress" }),
      ]),
    );
    expect(ids(rows)).toEqual(["w-ok"]);
  });

  test("waitingKey changes with the waiting labels and updated_at, and is empty when nothing waits", () => {
    expect(waitingKey([bead("w-1")])).toBe("");
    const a = waitingKey([waiting("w-1", ["waiting:ryan"])]);
    expect(a).not.toBe("");
    expect(waitingKey([waiting("w-1", ["waiting:ryan"], { updated_at: nov(16) })])).not.toBe(a);
    expect(waitingKey([waiting("w-1", ["waiting:ryan"], { status: "closed" })])).toBe("");
  });
});

describe("the drawer's columns", () => {
  test("a bead can be in Overdue and Stale at once; every column counts from its selector", () => {
    const b = bead("w-1", { due_at: nov(1), status: "in_progress", updated_at: nov(2, 12), labels: ["waiting:ryan"] });
    const cols = attentionColumns(input([b]));
    expect(cols.map((c) => c.rows.length)).toEqual([1, 0, 1, 1]);
  });
});

describe("drawer navigation", () => {
  const cols: DrawerCols = [["a1", "a2", "a3"], [], ["c1"], ["d1", "d2"]];

  test("starts on the first row of the first column with rows", () => {
    expect(firstFocus(cols)).toEqual({ col: 0, row: 0, id: "a1" });
    expect(firstFocus([[], ["b1"]])).toEqual({ col: 1, row: 0, id: "b1" });
    expect(firstFocus([[], [], [], []])).toBeNull();
  });

  test("j and k move within the column and stop at the ends", () => {
    const f = { col: 0, row: 0, id: "a1" };
    expect(moveInColumn(cols, f, 1)).toEqual({ col: 0, row: 1, id: "a2" });
    expect(moveInColumn(cols, f, -1)).toEqual(f);
    expect(moveInColumn(cols, { col: 0, row: 2, id: "a3" }, 1)).toEqual({ col: 0, row: 2, id: "a3" });
    expect(moveInColumn(cols, f, "last")).toEqual({ col: 0, row: 2, id: "a3" });
    expect(moveInColumn(cols, { col: 0, row: 2, id: "a3" }, "first")).toEqual(f);
  });

  test("h and l skip empty columns and keep the row position, clamped", () => {
    const a3 = { col: 0, row: 2, id: "a3" };
    expect(moveAcross(cols, a3, 1)).toEqual({ col: 2, row: 0, id: "c1" });
    expect(moveAcross(cols, { col: 0, row: 1, id: "a2" }, 1)).toEqual({ col: 2, row: 0, id: "c1" });
    expect(moveAcross(cols, { col: 2, row: 0, id: "c1" }, 1)).toEqual({ col: 3, row: 0, id: "d1" });
    expect(moveAcross(cols, { col: 3, row: 1, id: "d2" }, -1)).toEqual({ col: 2, row: 0, id: "c1" });
    expect(moveAcross(cols, { col: 2, row: 0, id: "c1" }, -1)).toEqual({ col: 0, row: 0, id: "a1" });
  });

  test("h and l stay put at the edges", () => {
    expect(moveAcross(cols, { col: 0, row: 1, id: "a2" }, -1)).toEqual({ col: 0, row: 1, id: "a2" });
    expect(moveAcross(cols, { col: 3, row: 1, id: "d2" }, 1)).toEqual({ col: 3, row: 1, id: "d2" });
  });

  test("refocus follows the bead when its column changes", () => {
    expect(refocus([["a0", "a1", "a2"]], { col: 0, row: 0, id: "a2" })).toEqual({ col: 0, row: 2, id: "a2" });
  });

  test("refocus keeps the position when the bead leaves, else moves to the nearest column", () => {
    expect(refocus([["a1", "a3"]], { col: 0, row: 1, id: "a2" })).toEqual({ col: 0, row: 1, id: "a3" });
    expect(refocus([["a1"]], { col: 0, row: 2, id: "a3" })).toEqual({ col: 0, row: 0, id: "a1" });
    expect(refocus([["a1"], [], ["c1"]], { col: 1, row: 0, id: "b1" })).toEqual({ col: 0, row: 0, id: "a1" });
    expect(refocus([[], [], ["c1"]], { col: 1, row: 0, id: "b1" })).toEqual({ col: 2, row: 0, id: "c1" });
    expect(refocus([[], []], { col: 1, row: 0, id: "b1" })).toBeNull();
    expect(refocus([["a1"]], null)).toEqual({ col: 0, row: 0, id: "a1" });
  });
});
