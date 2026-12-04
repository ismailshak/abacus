// End-to-end against the real bd binary, in a synthetic scratch database.
// Opt-in: runs only when bd is on PATH and ABACUS_BD_TESTS=1 (bun run test:bd).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { BdCliBackend } from "../src/server/beads/bd-cli.ts";
import { BeadStore } from "../src/server/beads/store.ts";
import { bunRuntime } from "../src/server/main.ts";
import type { Runtime } from "../src/server/runtime.ts";
import type { ServerEvent } from "../src/shared/types.ts";
import { LABEL_BUCKETS } from "./support/fakes.ts";
import { createScratchDb, hasBd, seed, type ScratchDb } from "./support/scratch-db.ts";

const T = 120_000;

describe.skipIf(!hasBd() || process.env.ABACUS_BD_TESTS !== "1")("bd integration", () => {
  let db: ScratchDb;
  let ids: Record<string, string>;
  let store: BeadStore;
  const events: ServerEvent[] = [];

  beforeAll(async () => {
    db = createScratchDb("it");
    ids = seed(db);
    const base = bunRuntime();
    // Keep bd's identity isolated from the user's git config.
    const runtime: Runtime = {
      ...base,
      spawn: (cmd, opts) => base.spawn(cmd, { ...opts, env: { ...db.env, ...opts.env } }),
    };
    const backend = new BdCliBackend({ runtime, beadsDir: db.dir, buckets: LABEL_BUCKETS, debounceMs: 100 });
    store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "tester" });
    await store.start();
    store.subscribe((e) => events.push(e));
  }, T);

  afterAll(() => {
    store?.stop();
    db?.remove();
  });

  const get = (key: string) => store.bead(ids[key] ?? "");
  const ok = async (m: Parameters<BeadStore["mutate"]>[0]) => {
    const res = await store.mutate(m);
    if (!res.ok) throw new Error(`${m.op} failed: ${res.error.code} ${res.error.message}`);
  };
  /**
   * Waits until the store and the file watcher have gone quiet: the queue is idle and no
   * event arrived for a few debounce windows. A watcher that has nothing to report emits
   * nothing, so there is no event to wait on; this polls for quiescence instead.
   */
  const quiet = async () => {
    for (;;) {
      await store.idle();
      const seen = events.length;
      await Bun.sleep(300);
      await store.idle();
      if (events.length === seen) return;
    }
  };
  /** The graph bd has now, for comparison with the store's view. */
  const fresh = () => {
    const list = db.json<{ id: string }[]>("list", "--all", "-n", "0", "--json");
    return new Set(list.map((b) => b.id));
  };

  test("loads the seeded graph with statuses", () => {
    expect(store.isLoaded).toBe(true);
    expect(store.beads().beads.length).toBe(8);
    expect(store.statusList().some((s) => s.name === "review" && s.custom)).toBe(true);
    expect(get("seeds")?.parent).toBe(ids.epic ?? "");
  });

  test(
    "field writes land in bd and the store keeps bd's values",
    async () => {
      const id = ids.report ?? "";
      await ok({ op: "priority", id, priority: 3 });
      await ok({ op: "text", id, field: "notes", value: "-starts with a dash", base: "" });
      await ok({ op: "text", id, field: "description", value: "line 1\nline 2", base: "" });
      await ok({ op: "assignee", id, assignee: "sam" });
      await ok({ op: "due", id, date: "2026-12-24" });
      await ok({ op: "defer", id, date: "2026-12-20" });
      await ok({ op: "labels", id, add: ["alpha", "beta"] });
      await ok({ op: "bucket", id, bucket: "b-home" });
      const [raw] = db.json<Record<string, unknown>[]>("list", "--all", "--id", id, "-n", "0", "--json");
      expect(raw).toMatchObject({
        priority: 3,
        notes: "-starts with a dash",
        description: "line 1\nline 2",
        assignee: "sam",
        labels: ["alpha", "b-home", "beta"],
      });
      expect(get("report")).toMatchObject({ priority: 3, assignee: "sam", labels: ["alpha", "b-home", "beta"] });
      expect(get("report")?.due_at).toBe(String(raw?.due_at));
      expect(get("report")?.defer_until).toBe(String(raw?.defer_until));
      await ok({ op: "due", id, date: null });
      expect(get("report")?.due_at).toBeNull();
    },
    T,
  );

  test(
    "a text edit against a stale base is a conflict carrying bd's value",
    async () => {
      const id = ids.later ?? "";
      const base = get("later")?.notes ?? "";
      db.json("update", id, "--notes=changed outside", "--json");
      const res = await store.mutate({ op: "text", id, field: "notes", value: "mine", base });
      expect(res.ok).toBe(false);
      expect(res.ok === false && res.error.code).toBe("conflict");
      expect(res.ok === false && res.error.current?.notes).toBe("changed outside");
      expect(get("later")?.notes).toBe("changed outside");
    },
    T,
  );

  test(
    "status flow: claim refusal, forced claim, review, blocked close, forced close, reopen",
    async () => {
      const seeds = ids.seeds ?? "";
      const plant = ids.plant ?? "";
      const refused = await store.mutate({ op: "status", id: seeds, status: "in_progress" });
      expect(refused.ok === false && refused.error.code).toBe("claimed");
      expect(get("seeds")?.assignee).toBe("alex");
      await ok({ op: "status", id: seeds, status: "in_progress", force: true });
      expect(get("seeds")).toMatchObject({ status: "in_progress", assignee: "tester" });
      await ok({ op: "status", id: seeds, status: "review" });
      expect(get("seeds")?.status).toBe("review");

      const blocked = await store.mutate({ op: "status", id: plant, status: "closed" });
      expect(blocked.ok === false && blocked.error.code).toBe("blocked");
      expect(get("plant")?.status).toBe("open");
      await ok({ op: "status", id: plant, status: "closed", reason: "done anyway", force: true });
      expect(get("plant")).toMatchObject({ status: "closed", close_reason: "done anyway" });
      await ok({ op: "status", id: plant, status: "in_progress" });
      expect(get("plant")).toMatchObject({ status: "in_progress", closed_at: null });
    },
    T,
  );

  test(
    "dependencies add and remove",
    async () => {
      const id = ids.loose ?? "";
      await ok({ op: "dep-add", id, dependsOn: ids.review ?? "" });
      expect(get("loose")?.dependencies).toEqual([{ depends_on_id: ids.review ?? "", type: "blocks" }]);
      await ok({ op: "dep-remove", id, dependsOn: ids.review ?? "" });
      expect(get("loose")?.dependencies).toEqual([]);
      const [raw] = db.json<Record<string, unknown>[]>("list", "--all", "--id", id, "-n", "0", "--json");
      expect(raw?.dependencies ?? []).toEqual([]);
    },
    T,
  );

  test(
    "our own writes cause no refresh diffs once the watcher settles",
    async () => {
      await quiet();
      const before = events.length;
      await ok({ op: "priority", id: ids.review ?? "", priority: 1 });
      await quiet();
      const after = events.slice(before).map((e) => (e.type === "diff" ? `diff:${e.cause.kind}` : e.type));
      expect(after).toEqual(["diff:optimistic", "diff:confirmed", "settled"]);
    },
    T,
  );

  test(
    "external changes arrive as refresh diffs, including deletes",
    async () => {
      const before = events.length;
      db.json("update", ids.review ?? "", "--title=Renamed outside", "--json");
      db.bd("delete", ids.loose ?? "", "--force", "--json");
      for (let i = 0; i < 50 && (get("review")?.title !== "Renamed outside" || get("loose")); i++) await Bun.sleep(100);
      expect(get("review")?.title).toBe("Renamed outside");
      expect(get("loose")).toBeUndefined();
      expect(events.slice(before).some((e) => e.type === "diff" && e.cause.kind === "refresh")).toBe(true);
    },
    T,
  );

  test(
    "delete with children",
    async () => {
      await ok({ op: "delete", id: ids.epic ?? "", withChildren: true });
      for (const key of ["epic", "seeds", "plant"]) expect(get(key)).toBeUndefined();
      const left = fresh();
      for (const key of ["epic", "seeds", "plant"]) expect(left.has(ids[key] ?? "")).toBe(false);
      await store.idle();
      expect(new Set(store.beads().beads.map((b) => b.id))).toEqual(left);
    },
    T,
  );
});

// A few representative lane moves through the store into real bd (the full
// from/to table is covered by the pure logic tests in bd-cli.test.ts), plus
// refused claims that must leave the bead as it was.
describe.skipIf(!hasBd() || process.env.ABACUS_BD_TESTS !== "1")("bd integration: lane moves", () => {
  const moves = [
    { from: "open", to: "in_progress" },
    { from: "blocked", to: "open" },
    { from: "in_progress", to: "review" },
    { from: "review", to: "closed" },
    { from: "closed", to: "open" },
    { from: "deferred", to: "in_progress" },
  ];
  const title = (from: string, to: string) => `${from} to ${to}`;

  let db: ScratchDb;
  let store: BeadStore;
  const idOf = new Map<string, string>();

  beforeAll(async () => {
    db = createScratchDb("mv");
    const titles = [...moves.map((m) => title(m.from, m.to)), "taken review", "taken closed"];
    const plan = `${db.dir}/../moves.md`;
    writeFileSync(plan, titles.map((t) => `## ${t}\n`).join("\n"));
    for (const b of db.json<{ id: string; title: string }[]>("create", "-f", plan, "--json")) idOf.set(b.title, b.id);
    const ids = (pred: (from: string) => boolean) =>
      moves.filter((m) => pred(m.from)).map((m) => idOf.get(title(m.from, m.to)) ?? "");
    const taken = [idOf.get("taken review") ?? "", idOf.get("taken closed") ?? ""];
    db.json("update", ...taken, "--assignee=alex", "--json");
    db.json("update", ...ids((f) => f === "review"), taken[0] ?? "", "--status=review", "--json");
    for (const status of ["deferred", "blocked", "in_progress"])
      db.json("update", ...ids((f) => f === status), `--status=${status}`, "--json");
    db.json("close", ...ids((f) => f === "closed"), taken[1] ?? "", "--reason=finished", "--force", "--json");

    const base = bunRuntime();
    const runtime: Runtime = {
      ...base,
      spawn: (cmd, opts) => base.spawn(cmd, { ...opts, env: { ...db.env, ...opts.env } }),
    };
    const backend = new BdCliBackend({ runtime, beadsDir: db.dir, buckets: LABEL_BUCKETS, debounceMs: 100 });
    store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "tester" });
    await store.start();
  }, T);

  afterAll(() => {
    store?.stop();
    db?.remove();
  });

  const inBd = () =>
    new Map(
      db
        .json<Record<string, unknown>[]>("list", "--all", "-n", "0", "--json")
        .map((b) => [String(b.title), b] as const),
    );

  test(
    "every lane move lands in bd",
    async () => {
      expect(store.beads().beads.length).toBe(moves.length + 2);
      for (const { from, to } of moves) {
        const id = idOf.get(title(from, to)) ?? "";
        expect(store.bead(id)?.status).toBe(from);
        const res = await store.mutate({ op: "status", id, status: to });
        if (!res.ok) throw new Error(`${from} -> ${to}: ${res.error.code} ${res.error.message}`);
        expect(store.bead(id)?.status).toBe(to);
      }
      const after = inBd();
      for (const { from, to } of moves) {
        const raw = after.get(title(from, to));
        expect({ move: `${from} -> ${to}`, status: raw?.status }).toEqual({ move: `${from} -> ${to}`, status: to });
        if (to === "in_progress") expect(raw?.assignee).toBe("tester");
        if (to === "closed") expect(raw?.closed_at).toBeTruthy();
        else expect(raw?.closed_at ?? null).toBeNull();
      }
    },
    T,
  );

  test(
    "a refused claim from review or closed leaves the bead as it was, and force takes it over",
    async () => {
      for (const [name, status] of [
        ["taken review", "review"],
        ["taken closed", "closed"],
      ] as const) {
        const id = idOf.get(name) ?? "";
        const refused = await store.mutate({ op: "status", id, status: "in_progress" });
        expect(refused.ok === false && refused.error.code).toBe("claimed");
        expect(store.bead(id)).toMatchObject({ status, assignee: "alex" });
        const raw = inBd().get(name);
        expect(raw).toMatchObject({ status, assignee: "alex" });
        if (status === "closed") expect(raw?.close_reason).toBe("finished");

        const forced = await store.mutate({ op: "status", id, status: "in_progress", force: true });
        if (!forced.ok) throw new Error(`${name}: ${forced.error.code} ${forced.error.message}`);
        expect(inBd().get(name)).toMatchObject({ status: "in_progress", assignee: "tester" });
      }
      await store.idle();
      expect(store.bead(idOf.get("taken closed") ?? "")).toMatchObject({ status: "in_progress", assignee: "tester" });
    },
    T,
  );
});

// allowOthersBeadStatusChanges: moving someone else's bead into in_progress keeps their assignee in real bd.
describe.skipIf(!hasBd() || process.env.ABACUS_BD_TESTS !== "1")("bd integration: allowOthersBeadStatusChanges", () => {
  const FROM = ["open", "review", "closed"];
  let db: ScratchDb;
  let store: BeadStore;
  const idOf = new Map<string, string>();

  beforeAll(async () => {
    db = createScratchDb("keep");
    const titles = [...FROM.map((s) => `alex ${s}`), "mine", "free"];
    const plan = `${db.dir}/../keep.md`;
    writeFileSync(plan, titles.map((t) => `## ${t}\n`).join("\n"));
    for (const b of db.json<{ id: string; title: string }[]>("create", "-f", plan, "--json")) idOf.set(b.title, b.id);
    const id = (t: string) => idOf.get(t) ?? "";
    db.json("update", ...FROM.map((s) => id(`alex ${s}`)), "--assignee=alex", "--json");
    db.json("update", id("mine"), "--assignee=tester", "--json");
    db.json("update", id("alex review"), "--status=review", "--json");
    db.json("close", id("alex closed"), "--reason=finished", "--force", "--json");

    const base = bunRuntime();
    const runtime: Runtime = {
      ...base,
      spawn: (cmd, opts) => base.spawn(cmd, { ...opts, env: { ...db.env, ...opts.env } }),
    };
    const backend = new BdCliBackend({
      runtime,
      beadsDir: db.dir,
      buckets: LABEL_BUCKETS,
      debounceMs: 100,
      claims: { me: "tester", allowOthersBeadStatusChanges: true },
    });
    store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "tester" });
    await store.start();
  }, T);

  afterAll(() => {
    store?.stop();
    db?.remove();
  });

  const inBd = () =>
    new Map(
      db
        .json<Record<string, unknown>[]>("list", "--all", "-n", "0", "--json")
        .map((b) => [String(b.title), b] as const),
    );

  test(
    "someone else's bead moves without a claim; unassigned and mine are claimed",
    async () => {
      for (const name of [...FROM.map((s) => `alex ${s}`), "mine", "free"]) {
        const res = await store.mutate({ op: "status", id: idOf.get(name) ?? "", status: "in_progress" });
        if (!res.ok) throw new Error(`${name}: ${res.error.code} ${res.error.message}`);
      }
      await store.idle();
      const after = inBd();
      for (const s of FROM) {
        expect(after.get(`alex ${s}`)).toMatchObject({ status: "in_progress", assignee: "alex" });
        expect(store.bead(idOf.get(`alex ${s}`) ?? "")).toMatchObject({ status: "in_progress", assignee: "alex" });
      }
      expect(after.get("mine")).toMatchObject({ status: "in_progress", assignee: "tester" });
      expect(after.get("free")).toMatchObject({ status: "in_progress", assignee: "tester" });
    },
    T,
  );

  test(
    "someone else's bead closes with its reason; an open child still stops it",
    async () => {
      const id = (t: string) => idOf.get(t) ?? "";
      const closed = await store.mutate({ op: "status", id: id("alex open"), status: "closed", reason: "shipped" });
      if (!closed.ok) throw new Error(`alex open: ${closed.error.code} ${closed.error.message}`);
      await store.idle();
      expect(inBd().get("alex open")).toMatchObject({ status: "closed", close_reason: "shipped", assignee: "alex" });

      const kid = db.json<{ id: string }>("create", "kid", `--parent=${id("alex review")}`, "--json");
      store.requestReload();
      await store.idle();
      expect(store.bead(kid.id)).toBeDefined();
      const refused = await store.mutate({ op: "status", id: id("alex review"), status: "closed" });
      expect(refused.ok ? null : refused.error.code).toBe("blocked");
      await store.idle();
      expect(inBd().get("alex review")?.status).not.toBe("closed");
    },
    T,
  );
});
