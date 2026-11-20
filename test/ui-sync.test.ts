import { describe, expect, test } from "bun:test";
import type { Bead, ServerEvent } from "../src/shared/types.ts";
import { dueInfo, fmtDay } from "../src/ui/lib/dates.ts";
import { BeadMirror, mutationContext } from "../src/ui/lib/sync.ts";
import { bead, LABEL_BUCKETS, STATUSES } from "./support/fakes.ts";

const ctx = mutationContext(
  STATUSES.map((s) => s.name),
  { buckets: LABEL_BUCKETS, me: "" },
);
type Diff = Extract<ServerEvent, { type: "diff" }>;
const diff = (version: number, upserted: Bead[], cause: Diff["cause"] = { kind: "refresh" }): Diff => ({
  type: "diff",
  version,
  upserted,
  removed: [],
  cause,
});

describe("BeadMirror", () => {
  test("applies diffs in order; flags stale and gaps", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")], STATUSES);
    expect(m.diff(diff(2, [bead("a", { title: "A" })]))).toBe("ok");
    expect(m.view(ctx).get("a")?.title).toBe("A");
    expect(m.diff(diff(2, [bead("a", { title: "old" })]))).toBe("stale");
    expect(m.diff(diff(4, [bead("b")]))).toBe("gap");
    expect(m.view(ctx).has("b")).toBe(false);
  });

  test("pending mutations show at once and drop when the server names them", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")], STATUSES);
    const server = m.view(ctx);
    m.add("m1", { op: "priority", id: "a", priority: 0 });
    expect(m.view(ctx).get("a")?.priority).toBe(0);
    expect(server.get("a")?.priority).toBe(2); // the server copy is untouched

    // An unrelated refresh keeps the pending change on top.
    m.diff(diff(2, [bead("a", { title: "renamed" })]));
    expect(m.view(ctx).get("a")).toMatchObject({ title: "renamed", priority: 0 });

    // The optimistic diff for m1 carries it; pending is dropped.
    m.diff(diff(3, [bead("a", { title: "renamed", priority: 0 })], { kind: "optimistic", mutationId: "m1" }));
    expect(m.pendingCount).toBe(0);
    expect(m.view(ctx).get("a")?.priority).toBe(0);
  });

  test("rollback restores the server value", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")], STATUSES);
    m.add("m1", { op: "status", id: "a", status: "in_progress" });
    expect(m.view(ctx).get("a")?.status).toBe("in_progress");
    m.drop("m1");
    expect(m.view(ctx).get("a")?.status).toBe("open");
  });

  test("view is the server map itself when nothing is pending", () => {
    const m = new BeadMirror();
    m.snapshot(1, [bead("a")]);
    expect(m.view(ctx)).toBe(m.view(ctx));
  });
});

describe("dueInfo", () => {
  // Local-time dates, built the way bd stores them (local midnight).
  const now = new Date(2026, 10, 17, 15, 0).getTime();
  const at = (y: number, mo: number, d: number) => new Date(y, mo, d).toISOString();
  const due = (
    iso: string | null,
    o: Partial<{ deferred: boolean; done: boolean }> = {},
    defer: string | null = null,
  ) => dueInfo({ due_at: iso, defer_until: defer }, { now, deferred: false, done: false, ...o });

  test("today and tomorrow are soon and read differently; no date is nothing", () => {
    const today = due(at(2026, 10, 17));
    const tomorrow = due(at(2026, 10, 18));
    expect(today?.tone).toBe("soon");
    expect(tomorrow?.tone).toBe("soon");
    expect(today?.text).not.toBe(tomorrow?.text);
    expect(due(null)).toBeNull();
  });

  test("a later date is plain and shows its day; a past one is overdue with the day count", () => {
    const later = due(at(2026, 10, 30));
    expect(later?.tone).toBe("plain");
    expect(later?.text).toBe(fmtDay(new Date(2026, 10, 30), now));
    const late2 = due(at(2026, 10, 15));
    expect(late2?.tone).toBe("overdue");
    expect(late2?.title).toContain("2");
  });

  test("overdue by one day is singular, by more is plural", () => {
    const one = due(at(2026, 10, 16))?.title ?? "";
    const two = due(at(2026, 10, 15))?.title ?? "";
    expect(two.replace("2", "1")).toBe(`${one}s`);
  });

  test("deferred shows the defer date, or a bare note when it has none; done is plain, never overdue", () => {
    const dated = due(null, { deferred: true }, at(2026, 11, 1));
    expect(dated?.tone).toBe("plain");
    expect(dated?.text).toContain(fmtDay(new Date(2026, 11, 1), now));
    const bare = due(null, { deferred: true });
    expect(bare?.text).not.toContain(fmtDay(new Date(2026, 11, 1), now));
    expect(due(at(2026, 10, 1), { done: true })?.tone).toBe("plain");
  });
});
