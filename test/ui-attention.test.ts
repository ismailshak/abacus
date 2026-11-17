import { describe, expect, test } from "bun:test";
import {
  ATTENTION_COLUMNS,
  attentionColumns,
  attentionRow,
  attentionTooltip,
  selectDueSoon,
  selectOverdue,
  selectStale,
  selectWaiting,
  type AttentionColumnDef,
  type AttentionInput,
} from "../src/ui/lib/attention.ts";
import { firstFocus, moveAcross, moveInColumn, refocus, type DrawerCols } from "../src/ui/lib/attention-nav.ts";
import type { Bead } from "../src/shared/types.ts";
import { bead } from "./support/fakes.ts";

function input(beads: Bead[]): AttentionInput {
  return { beads, byId: new Map(beads.map((b) => [b.id, b])), now: Date.UTC(2026, 10, 17), me: "me" };
}

describe("attention columns", () => {
  test("four columns, left to right, with the agreed headings and empty lines", () => {
    expect(ATTENTION_COLUMNS.map((c) => [c.kind, c.label, c.summary, c.empty])).toEqual([
      ["overdue", "Overdue", "overdue", "Nothing overdue"],
      ["dueSoon", "Due soon", "due soon", "Nothing due soon"],
      ["waiting", "Waiting on", "waiting", "Not waiting on anyone"],
      ["stale", "Stale", "stale", "Nothing stale"],
    ]);
  });

  test("the selectors are stubs for now and list nothing", () => {
    const i = input([bead("w-1", { due_at: "2020-01-01" })]);
    for (const select of [selectOverdue, selectDueSoon, selectWaiting, selectStale]) expect(select(i)).toEqual([]);
    expect(attentionColumns(i).map((c) => c.rows)).toEqual([[], [], [], []]);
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
    expect(cols[3]?.label).toBe("Stale");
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
    expect(attentionRow(bead("w-y"), byId, { text: "5d", tone: "plain" })).not.toHaveProperty("person");
  });

  test("the tooltip has the id and full title, then the epic and the measure detail", () => {
    const row = attentionRow(child, byId, { text: "3d late", tone: "overdue", detail: "Due 14 Nov" });
    expect(attentionTooltip(row)).toBe("w-c · Draw the drawer\nEpic: Big Picture\nDue 14 Nov");
    expect(attentionTooltip(attentionRow(bead("w-x"), byId, { text: "1d", tone: "plain" }))).toBe("w-x · w-x");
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
