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

const SETTINGS: AttentionInput["settings"] = {
  dueSoonDays: 7,
  staleActiveDays: 7,
  staleOpenDays: 30,
  activeStatuses: ["in_progress", "review"],
  waitingPrefix: "waiting:",
  showWaiting: true,
  dockBadge: true,
};

function input(beads: Bead[], over: Partial<AttentionInput> = {}): AttentionInput {
  return {
    beads,
    byId: new Map(beads.map((b) => [b.id, b])),
    now: NOW,
    me: "me",
    settings: SETTINGS,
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
    const b = bead("proj-1");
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
      bead("proj-late", { due_at: nov(10) }),
      bead("proj-1dz", { labels: ["b-ops", "waiting:ben"], updated_at: nov(17, 9) }),
      bead("proj-giu.1.3", { labels: ["b-site", "waiting:sam"], updated_at: nov(17, 9) }),
    ];
    const map = new Map(beads.map((b) => [b.id, b]));
    const cols = attentionColumns(input(beads, { beads: map.values() }));
    const waiting = cols.find((c) => c.kind === "waiting");
    expect(waiting?.rows.map((r) => [r.id, r.person])).toEqual([
      ["proj-1dz", "Ben"],
      ["proj-giu.1.3", "Sam"],
    ]);
    expect(ids(cols.find((c) => c.kind === "overdue")?.rows ?? [])).toEqual(["proj-late"]);
  });
});

describe("attentionRow", () => {
  const epic = bead("proj-e", { issue_type: "epic", title: "[PROJ-12] Big Picture" });
  const parent = bead("proj-p", { parent: "proj-e", issue_type: "feature" });
  const child = bead("proj-c", { parent: "proj-p", title: "Draw the drawer", issue_type: "bug" });
  const byId = new Map([epic, parent, child].map((b) => [b.id, b]));

  test("takes the id, title, type and nearest epic (tracker key dropped)", () => {
    const row = attentionRow(child, byId, { text: "3d late", tone: "overdue", detail: "Due 14 Nov" });
    expect(row).toEqual({
      key: "proj-c",
      id: "proj-c",
      title: "Draw the drawer",
      type: "bug",
      epic: { id: "proj-e", title: "Big Picture" },
      measure: { text: "3d late", tone: "overdue", detail: "Due 14 Nov" },
    });
  });

  test("has no epic outside one, and a person only when given", () => {
    const row = attentionRow(bead("proj-x"), byId, { text: "5d", tone: "plain" }, "Jo");
    expect(row.epic).toBeNull();
    expect(row.person).toBe("Jo");
    expect(row.key).not.toBe("proj-x");
    expect(attentionRow(bead("proj-y"), byId, { text: "5d", tone: "plain" })).not.toHaveProperty("person");
  });

  test("the tooltip has the id and full title, then the epic and the measure detail", () => {
    const row = attentionRow(child, byId, { text: "3d late", tone: "overdue", detail: "Due 14 Nov" });
    const lines = attentionTooltip(row).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("proj-c");
    expect(lines[0]).toContain("Draw the drawer");
    expect(lines[1]).toContain("Big Picture");
    expect(lines[2]).toBe("Due 14 Nov");
    expect(
      attentionTooltip(attentionRow(bead("proj-x"), byId, { text: "1d", tone: "plain" })).split("\n"),
    ).toHaveLength(1);
  });
});

describe("selectOverdue", () => {
  test("lists open beads due before today, most late first, with Nd late in the danger tone", () => {
    const rows = selectOverdue(
      input([
        bead("proj-a", { due_at: nov(14) }),
        bead("proj-b", { due_at: nov(1) }),
        bead("proj-c", { due_at: nov(16) }),
        bead("proj-d", { due_at: nov(10), status: "in_progress" }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-b", "proj-d", "proj-a", "proj-c"]);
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
    expect(selectOverdue(input([bead("proj-a", { due_at: nov(17) })], { now: late }))).toEqual([]);
    const justAfterMidnight = new Date(2026, 10, 18, 0, 1).getTime();
    expect(ids(selectOverdue(input([bead("proj-a", { due_at: nov(17) })], { now: justAfterMidnight })))).toEqual([
      "proj-a",
    ]);
  });

  test("closed beads are left out; deferred ones and epics stay in", () => {
    const rows = selectOverdue(
      input([
        bead("proj-closed", { due_at: nov(1), status: "closed" }),
        bead("proj-def", { due_at: nov(2), status: "deferred" }),
        bead("proj-epic", { due_at: nov(3), issue_type: "epic" }),
        bead("proj-none"),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-def", "proj-epic"]);
  });

  test("equal lateness orders by priority, then id", () => {
    const rows = selectOverdue(
      input([
        bead("proj-b", { due_at: nov(10), priority: 2 }),
        bead("proj-a", { due_at: nov(10), priority: 2 }),
        bead("proj-c", { due_at: nov(10), priority: 0 }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-c", "proj-a", "proj-b"]);
  });
});

describe("selectDueSoon", () => {
  test("lists beads due today through the window, soonest first, in the soon tone", () => {
    const rows = selectDueSoon(
      input([
        bead("proj-far", { due_at: nov(24) }),
        bead("proj-3", { due_at: nov(20) }),
        bead("proj-today", { due_at: nov(17) }),
        bead("proj-1", { due_at: nov(18) }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-today", "proj-1", "proj-3", "proj-far"]);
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
    const beads = [bead("proj-edge", { due_at: nov(24) }), bead("proj-out", { due_at: nov(25) })];
    expect(ids(selectDueSoon(input(beads)))).toEqual(["proj-edge"]);
    expect(ids(selectDueSoon(input(beads, { settings: { ...SETTINGS, dueSoonDays: 8 } })))).toEqual([
      "proj-edge",
      "proj-out",
    ]);
  });

  test("a window of 0 days lists only what is due today", () => {
    const beads = [bead("proj-today", { due_at: nov(17) }), bead("proj-tomorrow", { due_at: nov(18) })];
    const settings = { ...SETTINGS, dueSoonDays: 0 };
    expect(ids(selectDueSoon(input(beads, { settings })))).toEqual(["proj-today"]);
  });

  test("never overlaps Overdue; closed beads are left out", () => {
    const beads = [
      bead("proj-late", { due_at: nov(16) }),
      bead("proj-soon", { due_at: nov(18) }),
      bead("proj-done", { due_at: nov(18), status: "closed" }),
    ];
    expect(ids(selectDueSoon(input(beads)))).toEqual(["proj-soon"]);
    expect(ids(selectOverdue(input(beads)))).toEqual(["proj-late"]);
  });

  test("epics with due dates count", () => {
    expect(ids(selectDueSoon(input([bead("proj-e", { issue_type: "epic", due_at: nov(19) })])))).toEqual(["proj-e"]);
  });
});

describe("anythingDue (whether entering the Big Picture opens the drawer)", () => {
  test("true with an overdue bead or one due within the window", () => {
    expect(anythingDue(input([bead("proj-late", { due_at: nov(10) })]))).toBe(true);
    expect(anythingDue(input([bead("proj-soon", { due_at: nov(20) })]))).toBe(true);
    expect(anythingDue(input([bead("proj-today", { due_at: nov(17) })]))).toBe(true);
  });

  test("false when only Waiting on and Stale have beads, or nothing does", () => {
    const beads = [
      bead("proj-wait", { labels: ["waiting:ben"], updated_at: nov(17, 9) }),
      bead("proj-stale", { status: "in_progress", updated_at: nov(1) }),
      bead("proj-far", { due_at: nov(30) }),
      bead("proj-done", { due_at: nov(10), status: "closed" }),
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
        bead("proj-prog", { status: "in_progress", updated_at: nov(9, 12) }),
        bead("proj-rev", { status: "review", updated_at: nov(1, 12) }),
        bead("proj-open", { updated_at: new Date(2026, 9, 1, 12).toISOString() }),
        bead("proj-fresh", { status: "in_progress", updated_at: nov(15, 12) }),
        bead("proj-open-fresh", { updated_at: new Date(2026, 9, 25, 12).toISOString() }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-open", "proj-rev", "proj-prog"]);
    expect(rows.map((r) => r.measure.text.match(/\d+/)?.[0])).toEqual(["47", "16", "8"]);
    expect(rows.every((r) => r.measure.tone === "plain")).toBe(true);
    expect(rows[2]?.measure.detail).toContain("Nov 9");
    expect(rows[2]?.measure.detail).toContain("8 days");
    expect(rows[2]?.measure.facts).toHaveLength(1);
    expect(rows[2]?.measure.facts?.[0]).toMatchObject({ value: "Nov 9" });
  });

  test("exactly at the threshold is stale, one day short is not", () => {
    const beads = [
      bead("proj-7", { status: "in_progress", updated_at: nov(10, 23) }),
      bead("proj-6", { status: "in_progress", updated_at: nov(11, 1) }),
      bead("proj-30", { updated_at: new Date(2026, 9, 18, 8).toISOString() }),
      bead("proj-29", { updated_at: new Date(2026, 9, 19, 8).toISOString() }),
    ];
    expect(ids(selectStale(input(beads)))).toEqual(["proj-30", "proj-7"]);
  });

  test("epics are excluded; their activity shows through their children", () => {
    const beads = [
      bead("proj-epic", { issue_type: "epic", updated_at: nov(1, 9) }),
      bead("proj-task", { updated_at: new Date(2026, 8, 1, 9).toISOString() }),
    ];
    expect(ids(selectStale(input(beads)))).toEqual(["proj-task"]);
  });

  test("thresholds come from settings", () => {
    const beads = [
      bead("proj-a", { status: "review", updated_at: nov(15, 12) }),
      bead("proj-b", { updated_at: nov(12, 12) }),
    ];
    expect(ids(selectStale(input(beads)))).toEqual([]);
    const settings = { ...SETTINGS, staleActiveDays: 2, staleOpenDays: 5 };
    expect(ids(selectStale(input(beads, { settings })))).toEqual(["proj-b", "proj-a"]);
  });

  test("which statuses count as active comes from settings", () => {
    const beads = [
      bead("proj-a", { status: "review", updated_at: nov(5, 12) }),
      bead("proj-b", { status: "in_progress", updated_at: nov(5, 12) }),
    ];
    const settings = { ...SETTINGS, activeStatuses: ["in_progress"] };
    // Both are 12 days old: in_progress is past the 7-day active line, review only meets the 30-day open one.
    expect(ids(selectStale(input(beads, { settings })))).toEqual(["proj-b"]);
    expect(ids(selectStale(input(beads))).sort()).toEqual(["proj-a", "proj-b"]);
  });

  test("closed and deferred beads are excluded, including ones deferred by date; blocked uses the open threshold", () => {
    const old = new Date(2026, 0, 5, 12).toISOString();
    const rows = selectStale(
      input([
        bead("proj-closed", { status: "closed", updated_at: old }),
        bead("proj-deferred", { status: "deferred", updated_at: old }),
        bead("proj-until", { defer_until: nov(30), updated_at: old }),
        bead("proj-past-defer", { defer_until: nov(1), updated_at: old }),
        bead("proj-blocked", { status: "blocked", updated_at: old }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-blocked", "proj-past-defer"]);
  });
});

describe("selectWaiting", () => {
  const waiting = (id: string, labels: string[], over: Partial<Bead> = {}): Bead =>
    bead(id, { labels: ["b-work", ...labels], updated_at: nov(15, 9), ...over });

  test("the prefix comes from settings; an empty one lists nothing and drops the column", () => {
    const beads = [waiting("proj-1", ["waiting:sam"]), waiting("proj-2", ["on:ben"])];
    const custom = input(beads, { settings: { ...SETTINGS, waitingPrefix: "on:" } });
    expect(selectWaiting(custom).map((r) => [r.id, r.person])).toEqual([["proj-2", "Ben"]]);
    const off = input(beads, { settings: { ...SETTINGS, waitingPrefix: "" } });
    expect(selectWaiting(off)).toEqual([]);
    expect(attentionColumns(off).map((c) => c.kind)).toEqual(["overdue", "dueSoon", "stale"]);
    expect(attentionColumns(input(beads)).map((c) => c.kind)).toContain("waiting");
  });

  test("showWaiting off drops the column and the rows without touching the prefix", () => {
    const off = input([waiting("proj-1", ["waiting:sam"])], { settings: { ...SETTINGS, showWaiting: false } });
    expect(selectWaiting(off)).toEqual([]);
    expect(attentionColumns(off).map((c) => c.kind)).not.toContain("waiting");
  });

  test("one row per waiting label, sorted by name, with the capitalised name as the person chip", () => {
    const rows = selectWaiting(
      input([
        waiting("proj-1", ["waiting:sam"]),
        waiting("proj-2", ["waiting:ben"]),
        waiting("proj-3", ["waiting:ann-marie"]),
      ]),
    );
    expect(rows.map((r) => [r.id, r.person])).toEqual([
      ["proj-3", "Ann Marie"],
      ["proj-2", "Ben"],
      ["proj-1", "Sam"],
    ]);
  });

  test("a bead with two waiting labels shows once per person, with distinct row keys", () => {
    const rows = selectWaiting(input([waiting("proj-1", ["waiting:sam", "waiting:ben"])]));
    expect(rows.map((r) => r.person)).toEqual(["Ben", "Sam"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    expect(ids(rows)).toEqual(["proj-1", "proj-1"]);
  });

  test("within a person, the longest wait comes first", () => {
    const rows = selectWaiting(
      input([
        waiting("proj-new", ["waiting:sam"], { updated_at: nov(16, 9) }),
        waiting("proj-old", ["waiting:sam"], { updated_at: nov(3, 9) }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-old", "proj-new"]);
  });

  test("the wait starts at the label-add time when known, else at updated_at", () => {
    const beads = [waiting("proj-a", ["waiting:sam"]), waiting("proj-b", ["waiting:ben"], { updated_at: nov(16, 9) })];
    const waitingSince = new Map([["proj-a", { "waiting:sam": nov(10, 16) }]]);
    const rows = selectWaiting(input(beads, { waitingSince }));
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.measure]));
    expect(byId["proj-a"]?.text).toContain("7");
    expect(byId["proj-a"]?.detail).toContain("Sam");
    expect(byId["proj-a"]?.detail).toContain("Nov 10");
    expect(byId["proj-b"]?.text).toContain("1");
    expect(byId["proj-b"]?.detail).toContain("Ben");
    expect(byId["proj-b"]?.detail).toContain("Nov 16");
    expect(byId["proj-a"]?.facts?.[0]?.value).toBe("Sam");
    expect(byId["proj-a"]?.facts?.[1]).toMatchObject({ value: "Nov 10" });
    expect(byId["proj-b"]?.facts?.[1]).toMatchObject({ value: "Nov 16" });
    // A known start and an unknown one are told apart.
    expect(byId["proj-a"]?.facts?.[1]?.label).not.toBe(byId["proj-b"]?.facts?.[1]?.label);
  });

  test("each label has its own start", () => {
    const beads = [waiting("proj-1", ["waiting:sam", "waiting:ben"])];
    const waitingSince = new Map([["proj-1", { "waiting:sam": nov(7, 9), "waiting:ben": nov(14, 9) }]]);
    const rows = selectWaiting(input(beads, { waitingSince }));
    expect(rows.map((r) => [r.person, r.measure.text])).toEqual([
      ["Ben", "3d"],
      ["Sam", "10d"],
    ]);
  });

  test("a wait that began today reads 'today'; a start in the future never goes negative", () => {
    const rows = selectWaiting(
      input([
        waiting("proj-1", ["waiting:sam"], { updated_at: nov(17, 9) }),
        waiting("proj-2", ["waiting:sam"], { updated_at: nov(19, 9) }),
      ]),
    );
    expect(rows[0]?.measure.text).toBe(rows[1]?.measure.text ?? "");
    expect(rows[0]?.measure.text).not.toMatch(/\d/);
  });

  test("closed beads and non-waiting labels are ignored", () => {
    const rows = selectWaiting(
      input([
        waiting("proj-closed", ["waiting:sam"], { status: "closed" }),
        waiting("proj-other", ["blocked-on-sam", "waiting:"]),
        waiting("proj-ok", ["waiting:sam"], { status: "in_progress" }),
      ]),
    );
    expect(ids(rows)).toEqual(["proj-ok"]);
  });

  test("waitingKey changes with the waiting labels and updated_at, and is empty when nothing waits", () => {
    expect(waitingKey([bead("proj-1")], "waiting:")).toBe("");
    const a = waitingKey([waiting("proj-1", ["waiting:sam"])], "waiting:");
    expect(a).not.toBe("");
    expect(waitingKey([waiting("proj-1", ["waiting:sam"], { updated_at: nov(16) })], "waiting:")).not.toBe(a);
    expect(waitingKey([waiting("proj-1", ["waiting:sam"], { status: "closed" })], "waiting:")).toBe("");
    expect(waitingKey([waiting("proj-1", ["waiting:sam"])], "")).toBe("");
  });
});

describe("the drawer's columns", () => {
  test("a bead can be in Overdue and Stale at once; every column counts from its selector", () => {
    const b = bead("proj-1", {
      due_at: nov(1),
      status: "in_progress",
      updated_at: nov(2, 12),
      labels: ["waiting:sam"],
    });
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
