import { describe, expect, test } from "bun:test";
import type { Bead, ServerEvent, StatusDef } from "../src/shared/types.ts";
import { BeadMirror, mutationContext } from "../src/ui/lib/sync.ts";
import { bead, ID_BUCKETS } from "./support/fakes.ts";

const ctx = mutationContext(["open", "in_progress", "closed"], { buckets: ID_BUCKETS, me: "me" });
type Diff = Extract<ServerEvent, { type: "diff" }>;
const diff = (version: number, over: Partial<Diff> = {}): Diff => ({
  type: "diff",
  version,
  upserted: [],
  removed: [],
  cause: { kind: "refresh" },
  ...over,
});
const load = (beads: Bead[], version = 1) => {
  const m = new BeadMirror();
  m.snapshot(version, beads);
  return m;
};
const status = (name: string) => ({ name }) as unknown as StatusDef;

describe("BeadMirror removals", () => {
  test("a diff's removed ids leave the view and the server copy", () => {
    const m = load([bead("a"), bead("b")]);
    expect(m.diff(diff(2, { removed: ["a"] }))).toBe("ok");
    expect([...m.view(ctx).keys()]).toEqual(["b"]);
  });

  test("removing an id the mirror never had is harmless", () => {
    const m = load([bead("a")]);
    expect(m.diff(diff(2, { removed: ["nope"] }))).toBe("ok");
    expect([...m.view(ctx).keys()]).toEqual(["a"]);
  });

  test("an id both upserted and removed in one diff ends up removed", () => {
    const m = load([bead("a")]);
    m.diff(diff(2, { upserted: [bead("a", { title: "x" })], removed: ["a"] }));
    expect(m.view(ctx).has("a")).toBe(false);
  });

  test("a stale or gapped diff does not remove anything", () => {
    const m = load([bead("a")], 5);
    expect(m.diff(diff(5, { removed: ["a"] }))).toBe("stale");
    expect(m.diff(diff(9, { removed: ["a"] }))).toBe("gap");
    expect(m.view(ctx).has("a")).toBe(true);
    expect(m.version).toBe(5);
  });
});

describe("BeadMirror failing pending mutations", () => {
  test("a pending mutation that no longer applies is skipped, not thrown", () => {
    const m = load([bead("a"), bead("b")]);
    m.add("m1", { op: "priority", id: "a", priority: 0 });
    m.add("m2", { op: "priority", id: "b", priority: 0 });
    m.diff(diff(2, { removed: ["a"] }));
    const view = m.view(ctx);
    expect(view.has("a")).toBe(false);
    expect(view.get("b")?.priority).toBe(0);
    // Skipped for now but still tracked until a diff or drop names it.
    expect(m.pendingCount).toBe(2);
  });

  test("a mutation the check rejects leaves the view as the server has it", () => {
    const m = load([bead("a")]);
    m.add("m1", { op: "status", id: "a", status: "not-a-status" });
    expect(m.view(ctx).get("a")?.status).toBe("open");
  });

  test("one failing mutation does not stop later ones applying", () => {
    const m = load([bead("a")]);
    m.add("m1", { op: "status", id: "a", status: "not-a-status" });
    m.add("m2", { op: "priority", id: "a", priority: 4 });
    expect(m.view(ctx).get("a")).toMatchObject({ status: "open", priority: 4 });
  });

  test("a diff naming a mutation drops only that one; a refresh drops none", () => {
    const m = load([bead("a")]);
    m.add("m1", { op: "priority", id: "a", priority: 0 });
    m.add("m2", { op: "priority", id: "a", priority: 1 });
    m.diff(diff(2));
    expect(m.pendingCount).toBe(2);
    m.diff(diff(3, { cause: { kind: "optimistic", mutationId: "m1" } }));
    expect(m.has("m1")).toBe(false);
    expect(m.has("m2")).toBe(true);
  });

  test("drop reports whether the mutation was still pending", () => {
    const m = load([bead("a")]);
    m.add("m1", { op: "priority", id: "a", priority: 0 });
    expect(m.drop("m1")).toBe(true);
    expect(m.drop("m1")).toBe(false);
  });
});

describe("BeadMirror snapshot", () => {
  test("is not loaded until a snapshot arrives", () => {
    const m = new BeadMirror();
    expect(m.loaded).toBe(false);
    m.snapshot(0, []);
    expect(m.loaded).toBe(true);
  });

  test("a snapshot with a lower version resets the version and replaces the beads", () => {
    const m = load([bead("a"), bead("b")], 40);
    m.snapshot(3, [bead("c")]);
    expect(m.version).toBe(3);
    expect([...m.view(ctx).keys()]).toEqual(["c"]);
    // Diffs are now judged against the new version, not the old one.
    expect(m.diff(diff(4, { upserted: [bead("d")] }))).toBe("ok");
    expect(m.diff(diff(40, { upserted: [bead("e")] }))).toBe("gap");
  });

  test("keeps the previous statuses when the snapshot has none, and replaces them when it does", () => {
    const m = new BeadMirror();
    m.snapshot(1, [], [status("open")]);
    m.snapshot(2, []);
    expect(m.statuses).toHaveLength(1);
    m.snapshot(3, [], [status("x"), status("y")]);
    expect(m.statuses).toHaveLength(2);
  });

  test("pending mutations survive a snapshot and re-apply on the new beads", () => {
    const m = load([bead("a")]);
    m.add("m1", { op: "priority", id: "a", priority: 0 });
    m.snapshot(7, [bead("a", { title: "fresh" })]);
    expect(m.view(ctx).get("a")).toMatchObject({ title: "fresh", priority: 0 });
  });
});
