import { describe, expect, test } from "bun:test";
import { BackendError } from "../src/server/beads/backend.ts";
import { BeadStore, SerialQueue } from "../src/server/beads/store.ts";
import type { ServerEvent } from "../src/shared/types.ts";
import { bead, FakeBackend, LABEL_BUCKETS } from "./support/fakes.ts";

async function setup(beads = [bead("t-1"), bead("t-2")], me = "") {
  const backend = new FakeBackend(beads);
  const store = new BeadStore({
    backend,
    buckets: LABEL_BUCKETS,
    waitingPrefix: "waiting:",
    me,
    retryMs: 10,
    retryMaxMs: 40,
  });
  const events: ServerEvent[] = [];
  await store.start();
  store.subscribe((e) => events.push(e));
  return { backend, store, events };
}

const kinds = (events: ServerEvent[]) =>
  events.map((e) => (e.type === "diff" ? `diff:${e.cause.kind}` : e.type === "settled" ? `settled:${e.ok}` : e.type));

describe("SerialQueue", () => {
  test("runs tasks one at a time and survives failures", async () => {
    const q = new SerialQueue();
    const log: string[] = [];
    const a = q.run(async () => {
      await Bun.sleep(5);
      log.push("a");
    });
    const b = q.run(async () => {
      log.push("b");
      throw new Error("b failed");
    });
    const c = q.run(async () => log.push("c"));
    await a;
    await expect(b).rejects.toThrow("b failed");
    await c;
    expect(log).toEqual(["a", "b", "c"]);
  });
});

describe("BeadStore", () => {
  test("a subscriber gets a snapshot first", async () => {
    const { events } = await setup();
    expect(events[0]).toMatchObject({ type: "snapshot", version: 1, statuses: expect.any(Array) });
  });

  test("optimistic apply, then bd's values on confirm", async () => {
    const { backend, store, events } = await setup();
    backend.hold = true;
    const done = store.mutate({ op: "priority", id: "t-1", priority: 0, mutationId: "m1" });
    await Bun.sleep(0);
    expect(store.bead("t-1")?.priority).toBe(0); // before bd finishes
    expect(events[1]).toMatchObject({ type: "diff", version: 2, cause: { kind: "optimistic", mutationId: "m1" } });
    const held = backend.held[0];
    held?.done.resolve({ patches: [{ id: "t-1", priority: 0, updated_at: "2026-05-05T00:00:00Z" }], deleted: [] });
    expect(await done).toEqual({ ok: true, mutationId: "m1" });
    expect(store.bead("t-1")?.updated_at).toBe("2026-05-05T00:00:00Z");
    expect(kinds(events)).toEqual(["snapshot", "diff:optimistic", "diff:confirmed", "settled:true"]);
  });

  test("a failed write rolls back and reports the error", async () => {
    const { backend, store, events } = await setup();
    backend.onWrite = () => {
      throw new BackendError("claimed", "already assigned to alex");
    };
    const loadsBefore = backend.loads;
    const res = await store.mutate({ op: "status", id: "t-1", status: "in_progress", mutationId: "m1" });
    expect(res).toEqual({
      ok: false,
      mutationId: "m1",
      error: { code: "claimed", message: "already assigned to alex" },
    });
    expect(store.bead("t-1")?.status).toBe("open");
    expect(kinds(events)).toEqual(["snapshot", "diff:optimistic", "diff:rollback", "settled:false"]);
    const rollback = events[2];
    expect(rollback?.type === "diff" && rollback.upserted[0]?.status).toBe("open");
    // A failed write re-reads storage in case an undo did not take.
    await store.idle();
    expect(backend.loads).toBe(loadsBefore + 1);
  });

  test("a conflict refreshes the bead to bd's current value", async () => {
    const { backend, store } = await setup([bead("t-1", { notes: "a" })]);
    backend.onWrite = () => {
      throw new BackendError("conflict", "changed elsewhere", bead("t-1", { notes: "theirs" }));
    };
    const res = await store.mutate({ op: "text", id: "t-1", field: "notes", value: "mine", base: "a" });
    expect(res.ok === false && res.error.code).toBe("conflict");
    expect(res.ok === false && res.error.current?.notes).toBe("theirs");
    expect(store.bead("t-1")?.notes).toBe("theirs");
  });

  test("invalid mutations are rejected up front without events or writes", async () => {
    const { backend, store, events } = await setup([bead("t-1", { notes: "a" })]);
    const res = await store.mutate({ op: "text", id: "t-1", field: "notes", value: "x", base: "stale" });
    expect(res.ok === false && res.error.code).toBe("conflict");
    expect((await store.mutate({ op: "status", id: "t-1", status: "nope" })).ok).toBe(false);
    expect((await store.mutate({ op: "labels", id: "t-1", add: ["b-home"] })).ok).toBe(false);
    expect(backend.writes).toEqual([]);
    expect(kinds(events)).toEqual(["snapshot"]);
  });

  test("a reload that matches what we wrote sends nothing (no flicker)", async () => {
    const { backend, store, events } = await setup();
    await store.mutate({ op: "priority", id: "t-1", priority: 4 });
    const count = events.length;
    backend.touch();
    await store.idle();
    expect(backend.loads).toBe(2);
    expect(events.length).toBe(count);
  });

  test("an external change arrives as a refresh diff", async () => {
    const { backend, store, events } = await setup();
    backend.beads.set("t-3", bead("t-3"));
    backend.beads.delete("t-2");
    backend.touch();
    await store.idle();
    expect(events.at(-1)).toMatchObject({
      type: "diff",
      upserted: [{ id: "t-3" }],
      removed: ["t-2"],
      cause: { kind: "refresh" },
    });
  });

  test("a reload during an in-flight write keeps the optimistic change", async () => {
    const { backend, store } = await setup();
    backend.hold = true;
    const done = store.mutate({ op: "priority", id: "t-1", priority: 0 });
    backend.beads.set("t-2", bead("t-2", { title: "renamed elsewhere" }));
    store.requestReload(); // queued behind the write
    await Bun.sleep(0);
    expect(store.bead("t-1")?.priority).toBe(0);
    backend.held[0]?.done.resolve({ patches: [], deleted: [] });
    await done;
    await store.idle();
    expect(store.bead("t-1")?.priority).toBe(2); // the fake did not persist it, so bd's truth wins after reload
    expect(store.bead("t-2")?.title).toBe("renamed elsewhere");
  });

  test("pending mutations are re-applied over a reload that lands before their write", async () => {
    const { backend, store } = await setup();
    backend.hold = true;
    void store.mutate({ op: "priority", id: "t-1", priority: 3 });
    store.requestReload(); // queued between the two writes
    const second = store.mutate({ op: "priority", id: "t-2", priority: 0 });
    await Bun.sleep(0);
    backend.held[0]?.done.resolve({ patches: [], deleted: [] });
    await Bun.sleep(5);
    expect(backend.loads).toBe(2); // the reload ran
    expect(store.bead("t-2")?.priority).toBe(0); // still pending, still shown
    backend.held[1]?.done.resolve({ patches: [], deleted: [] });
    await second;
  });

  test("reload requests coalesce while one is waiting", async () => {
    const { backend, store } = await setup();
    backend.hold = true;
    void store.mutate({ op: "priority", id: "t-1", priority: 0 });
    store.requestReload();
    store.requestReload();
    store.requestReload();
    await Bun.sleep(0);
    backend.held[0]?.done.resolve({ patches: [], deleted: [] });
    await store.idle();
    expect(backend.loads).toBe(2);
  });

  test("delete removes children and strips links optimistically", async () => {
    const beads = [
      bead("t-1"),
      bead("t-1.1", { parent: "t-1" }),
      bead("t-2", { dependencies: [{ depends_on_id: "t-1.1", type: "blocks" }] }),
      bead("t-3", { parent: "t-1.1" }),
    ];
    const { backend, store } = await setup(beads);
    backend.hold = true;
    void store.mutate({ op: "delete", id: "t-1", withChildren: true });
    await Bun.sleep(0);
    expect(store.beads().beads.map((b) => b.id)).toEqual(["t-2"]);
    expect(store.bead("t-2")?.dependencies).toEqual([]);
  });

  test("claim shows config.me as the assignee until bd reports", async () => {
    const { backend, store } = await setup([bead("t-1")], "me");
    backend.hold = true;
    void store.mutate({ op: "status", id: "t-1", status: "in_progress" });
    await Bun.sleep(0);
    expect(store.bead("t-1")).toMatchObject({ status: "in_progress", assignee: "me" });
  });

  test("load failure: sync error, mutations unavailable, retry recovers with a snapshot", async () => {
    const backend = new FakeBackend([bead("t-1")]);
    backend.failLoad = new Error("bd not found on PATH");
    const store = new BeadStore({
      backend,
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
      retryMs: 5,
      retryMaxMs: 10,
    });
    expect(await store.ready()).toBe(false);
    const events: ServerEvent[] = [];
    store.subscribe((e) => events.push(e));
    expect(events).toEqual([{ type: "sync", ok: false, error: "bd not found on PATH" }]);
    expect((await store.mutate({ op: "priority", id: "t-1", priority: 1 })).ok).toBe(false);
    backend.failLoad = null;
    await Bun.sleep(30);
    await store.idle();
    const recovered = kinds(events).slice(-2);
    expect(recovered).toEqual(["snapshot", "sync"]);
    expect(events.at(-1)).toEqual({ type: "sync", ok: true });
    expect((await store.mutate({ op: "priority", id: "t-1", priority: 1 })).ok).toBe(true);
    store.stop();
  });
});

describe("BeadStore onConfirmed", () => {
  async function hooked(opts: { throws?: boolean } = {}) {
    const backend = new FakeBackend([bead("t-1"), bead("t-2")]);
    const calls: { op: string; before?: string; after?: string }[] = [];
    const logs: string[] = [];
    const store = new BeadStore({
      backend,
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
      log: (m) => logs.push(m),
      onConfirmed: (m, before, after) => {
        calls.push({ op: m.op, ...(before && { before: before.status }), ...(after && { after: after.status }) });
        if (opts.throws) throw new Error("hook point broke");
      },
    });
    await store.start();
    return { backend, store, calls, logs };
  }

  test("fires once, after bd confirmed, with the bead before and after", async () => {
    const { backend, store, calls } = await hooked();
    backend.hold = true;
    const done = store.mutate({ op: "status", id: "t-1", status: "in_progress" });
    await Bun.sleep(0);
    expect(store.bead("t-1")?.status).toBe("in_progress"); // optimistic: nothing yet
    expect(calls).toEqual([]);
    backend.held[0]?.done.resolve({ patches: [], deleted: [] });
    await done;
    expect(calls).toEqual([{ op: "status", before: "open", after: "in_progress" }]);
  });

  test("not on a rolled-back write", async () => {
    const { backend, store, calls } = await hooked();
    backend.onWrite = () => {
      throw new BackendError("bd_failed", "nope");
    };
    const res = await store.mutate({ op: "status", id: "t-1", status: "closed" });
    expect(res.ok).toBe(false);
    await store.idle();
    expect(calls).toEqual([]);
  });

  test("not on a refresh of outside changes", async () => {
    const { backend, store, calls } = await hooked();
    backend.beads.set("t-1", bead("t-1", { status: "closed" }));
    backend.touch();
    await store.idle();
    expect(store.bead("t-1")?.status).toBe("closed");
    expect(calls).toEqual([]);
  });

  test("a rejected mutation never reaches it; consecutive moves see the previous move as `before`", async () => {
    const { store, calls } = await hooked();
    await store.mutate({ op: "status", id: "t-9", status: "closed" });
    await store.mutate({ op: "status", id: "t-1", status: "in_progress" });
    await store.mutate({ op: "status", id: "t-1", status: "closed" });
    expect(calls).toEqual([
      { op: "status", before: "open", after: "in_progress" },
      { op: "status", before: "in_progress", after: "closed" },
    ]);
  });

  test("a throwing callback is logged and does not fail the write", async () => {
    const { store, logs } = await hooked({ throws: true });
    expect(await store.mutate({ op: "status", id: "t-1", status: "closed" })).toMatchObject({ ok: true });
    expect(logs.join()).toContain("hook point broke");
  });
});
