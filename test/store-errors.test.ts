import { describe, expect, test } from "bun:test";
import type { BeadsBackend } from "../src/server/beads/backend.ts";
import { BeadStore } from "../src/server/beads/store.ts";
import type { ServerEvent } from "../src/shared/types.ts";
import { bead, FakeBackend, LABEL_BUCKETS } from "./support/fakes.ts";

async function setup(beads = [bead("t-1"), bead("t-2")], opts: { logs?: string[] } = {}) {
  const backend = new FakeBackend(beads);
  const store = new BeadStore({
    backend,
    buckets: LABEL_BUCKETS,
    waitingPrefix: "waiting:",
    me: "",
    retryMs: 5,
    retryMaxMs: 10,
    log: (m) => opts.logs?.push(m),
  });
  const events: ServerEvent[] = [];
  await store.start();
  store.subscribe((e) => events.push(e));
  return { backend, store, events };
}

describe("BeadStore write errors", () => {
  test("a non-backend error becomes bd_failed with its message and rolls back", async () => {
    const { backend, store } = await setup();
    backend.onWrite = () => {
      throw new Error("spawn exploded");
    };
    const res = await store.mutate({ op: "priority", id: "t-1", priority: 0, mutationId: "m1" });
    expect(res).toEqual({ ok: false, mutationId: "m1", error: { code: "bd_failed", message: "spawn exploded" } });
    expect(store.bead("t-1")?.priority).toBe(2);
  });

  test("a thrown non-Error value is stringified", async () => {
    const { backend, store } = await setup();
    backend.onWrite = () => {
      throw "plain string";
    };
    const res = await store.mutate({ op: "priority", id: "t-1", priority: 0 });
    expect(res.ok === false && res.error).toMatchObject({ code: "bd_failed", message: "plain string" });
  });

  test("a failed delete brings the bead and its child back", async () => {
    const { backend, store } = await setup([bead("t-1"), bead("t-1.1", { parent: "t-1" }), bead("t-2")]);
    backend.onWrite = () => {
      throw new Error("nope");
    };
    const res = await store.mutate({ op: "delete", id: "t-1", withChildren: true });
    expect(res.ok).toBe(false);
    expect(store.beads().beads.map((b) => b.id)).toEqual(["t-1", "t-1.1", "t-2"]);
    expect(store.bead("t-1.1")?.parent).toBe("t-1");
  });

  test("a failed write does not block the next one in the queue", async () => {
    const { backend, store } = await setup();
    let first = true;
    backend.onWrite = (m) => {
      if (first) {
        first = false;
        throw new Error("first fails");
      }
      return { patches: [{ id: m.id, priority: 0 }], deleted: [] };
    };
    const a = store.mutate({ op: "priority", id: "t-1", priority: 0 });
    const b = store.mutate({ op: "priority", id: "t-2", priority: 0 });
    expect((await a).ok).toBe(false);
    expect((await b).ok).toBe(true);
    expect(store.bead("t-1")?.priority).toBe(2);
    expect(store.bead("t-2")?.priority).toBe(0);
  });

  test("an id is generated when the request has none, and echoed back", async () => {
    const { store } = await setup();
    const res = await store.mutate({ op: "priority", id: "t-9", priority: 0 });
    expect(res.mutationId.length).toBeGreaterThan(0);
    expect(res.ok === false && res.error.code).toBe("not_found");
  });
});

describe("BeadStore load errors", () => {
  test("mutating before the first load reports unavailable", async () => {
    const backend = new FakeBackend([bead("t-1")]);
    const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "" });
    const res = await store.mutate({ op: "priority", id: "t-1", priority: 0 });
    expect(res.ok === false && res.error.code).toBe("unavailable");
  });

  test("a failed reload after a good load keeps the beads, reports once per message and recovers", async () => {
    const logs: string[] = [];
    const { backend, store, events } = await setup([bead("t-1")], { logs });
    backend.failLoad = new Error("db locked");
    backend.touch();
    await store.idle();
    expect(store.isLoaded).toBe(true);
    expect(store.error).toBe("db locked");
    expect(store.bead("t-1")).toBeDefined();
    expect(events.filter((e) => e.type === "sync")).toEqual([{ type: "sync", ok: false, error: "db locked" }]);
    // The same message again is not logged twice.
    await Bun.sleep(30);
    await store.idle();
    expect(logs.filter((l) => l.includes("db locked"))).toHaveLength(1);
    backend.failLoad = null;
    await Bun.sleep(30);
    await store.idle();
    expect(store.error).toBeNull();
    expect(events.at(-1)).toEqual({ type: "sync", ok: true });
    store.stop();
  });

  test("a watch that throws is logged and retried until it works", async () => {
    const logs: string[] = [];
    const backend = new FakeBackend([bead("t-1")]);
    let attempts = 0;
    const real = backend.watch.bind(backend);
    backend.watch = (cb) => {
      if (++attempts < 3) throw new Error("no such dir");
      return real(cb);
    };
    const store = new BeadStore({
      backend,
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
      retryMs: 5,
      retryMaxMs: 10,
      log: (m) => logs.push(m),
    });
    await store.start();
    await Bun.sleep(60);
    expect(attempts).toBe(3);
    expect(logs).toHaveLength(2);
    store.stop();
  });

  test("a stopped store ignores reload requests", async () => {
    const { backend, store } = await setup();
    store.stop();
    const loads = backend.loads;
    store.requestReload();
    await store.idle();
    expect(backend.loads).toBe(loads);
  });
});

describe("BeadStore listeners and waiting", () => {
  test("a throwing listener is logged and does not stop the others", async () => {
    const logs: string[] = [];
    const { store } = await setup([bead("t-1")], { logs });
    const got: string[] = [];
    store.subscribe(() => {
      if (got.length > 0) throw new Error("bad listener");
    });
    store.subscribe((e) => got.push(e.type));
    store.broadcast({ type: "sync", ok: true });
    expect(got).toEqual(["snapshot", "sync"]);
  });

  test("unsubscribing stops delivery", async () => {
    const { store } = await setup([bead("t-1")]);
    const got: string[] = [];
    const off = store.subscribe((e) => got.push(e.type));
    off();
    store.broadcast({ type: "sync", ok: true });
    expect(got).toEqual(["snapshot"]);
  });

  test("a bead whose history cannot be read is left out of waitingSince, and the others are kept", async () => {
    const backend = new FakeBackend([
      bead("t-1", { labels: ["waiting:bob"] }),
      bead("t-2", { labels: ["waiting:amy"] }),
      bead("t-3", { labels: ["waiting:amy"], status: "closed" }),
    ]);
    backend.labelAdds.set("t-2", [{ label: "waiting:amy", at: "2026-03-01T00:00:00Z" }]);
    backend.labelAdds.set("t-3", [{ label: "waiting:amy", at: "2026-03-01T00:00:00Z" }]);
    const real = backend.loadLabelAdds.bind(backend);
    backend.loadLabelAdds = async (id) => {
      if (id === "t-1") throw new Error("history failed");
      return real(id);
    };
    const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "" });
    await store.start();
    const res = await store.waitingSince();
    expect(Object.keys(res.since)).toEqual(["t-2"]);
    store.stop();
  });

  test("waitingSince asks the backend again only when updated_at changes", async () => {
    const backend = new FakeBackend([bead("t-1", { labels: ["waiting:amy"] })]);
    backend.labelAdds.set("t-1", [{ label: "waiting:amy", at: "2026-03-01T00:00:00Z" }]);
    const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "" });
    await store.start();
    await store.waitingSince();
    await store.waitingSince();
    expect(backend.labelAddLoads).toEqual(["t-1"]);
    store.stop();
  });

  test("the latest add wins when a label was added more than once", async () => {
    const backend = new FakeBackend([bead("t-1", { labels: ["waiting:amy"] })]);
    backend.labelAdds.set("t-1", [
      { label: "waiting:amy", at: "2026-03-05T00:00:00Z" },
      { label: "waiting:amy", at: "2026-03-01T00:00:00Z" },
    ]);
    const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "" });
    await store.start();
    expect((await store.waitingSince()).since["t-1"]).toEqual({ "waiting:amy": "2026-03-05T00:00:00Z" });
    store.stop();
  });

  test("comments propagate a backend failure to the caller", async () => {
    const backend: Partial<BeadsBackend> = {
      loadComments: async () => {
        throw new Error("comments boom");
      },
    };
    const store = new BeadStore({
      backend: backend as BeadsBackend,
      buckets: LABEL_BUCKETS,
      waitingPrefix: "waiting:",
      me: "",
    });
    await expect(store.comments("t-1")).rejects.toThrow("comments boom");
  });
});
