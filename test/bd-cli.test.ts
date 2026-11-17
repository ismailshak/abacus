import { describe, expect, test } from "bun:test";
import { BackendError } from "../src/server/beads/backend.ts";
import { BdCliBackend, planCommands } from "../src/server/beads/bd-cli.ts";
import type { SpawnResult } from "../src/server/runtime.ts";
import type { Bead, Mutation } from "../src/shared/types.ts";
import { bead, fakeRuntime } from "./support/fakes.ts";

const view = new Map<string, Bead>(
  [
    bead("t-1", { labels: ["b-work", "urgent"] }),
    bead("t-2", { status: "closed", closed_at: "2026-01-02T00:00:00Z" }),
    bead("t-3", { assignee: "alex" }),
    bead("t-4", { labels: ["b-home", "b-work"] }),
    bead("t-1.1", { parent: "t-1" }),
    bead("t-1.1.1", { parent: "t-1.1" }),
  ].map((b) => [b.id, b]),
);

const plan = (m: Mutation) => planCommands(m, view, "b-").map((c) => c.args);

describe("planCommands", () => {
  test("status", () => {
    expect(plan({ op: "status", id: "t-1", status: "in_progress" })).toEqual([["update", "t-1", "--claim", "--json"]]);
    expect(plan({ op: "status", id: "t-3", status: "in_progress", force: true })).toEqual([
      ["update", "t-3", "--assignee=", "--force", "--json"],
      ["update", "t-3", "--claim", "--json"],
    ]);
    expect(plan({ op: "status", id: "t-1", status: "review" })).toEqual([
      ["update", "t-1", "--status=review", "--json"],
    ]);
    expect(plan({ op: "status", id: "t-1", status: "closed", reason: "done", force: true })).toEqual([
      ["close", "t-1", "--reason=done", "--force", "--json"],
    ]);
    expect(plan({ op: "status", id: "t-2", status: "closed" })).toEqual([]);
    expect(plan({ op: "status", id: "t-2", status: "open" })).toEqual([["reopen", "t-2", "--json"]]);
    expect(plan({ op: "status", id: "t-2", status: "review" })).toEqual([
      ["reopen", "t-2", "--json"],
      ["update", "t-2", "--status=review", "--json"],
    ]);
    expect(plan({ op: "status", id: "t-2", status: "in_progress" })).toEqual([
      ["reopen", "t-2", "--json"],
      ["update", "t-2", "--claim", "--json"],
    ]);
  });

  test("fields use --flag=value so values starting with - stay values", () => {
    expect(plan({ op: "priority", id: "t-1", priority: 0 })).toEqual([["update", "t-1", "--priority=0", "--json"]]);
    expect(plan({ op: "text", id: "t-1", field: "acceptance_criteria", value: "-x", base: "" })).toEqual([
      ["update", "t-1", "--acceptance=-x", "--json"],
    ]);
    expect(plan({ op: "text", id: "t-1", field: "description", value: "", base: "a" })).toEqual([
      ["update", "t-1", "--description=", "--json"],
    ]);
    expect(plan({ op: "assignee", id: "t-3", assignee: "", force: true })).toEqual([
      ["update", "t-3", "--assignee=", "--force", "--json"],
    ]);
    expect(plan({ op: "due", id: "t-1", date: "2026-12-01" })).toEqual([
      ["update", "t-1", "--due=2026-12-01", "--json"],
    ]);
    expect(plan({ op: "defer", id: "t-1", date: null })).toEqual([["update", "t-1", "--defer=", "--json"]]);
  });

  test("labels and buckets", () => {
    expect(plan({ op: "labels", id: "t-1", add: ["a", "b"], remove: ["urgent"] })).toEqual([
      ["update", "t-1", "--add-label=a,b", "--remove-label=urgent", "--json"],
    ]);
    expect(plan({ op: "bucket", id: "t-1", bucket: "b-home" })).toEqual([
      ["update", "t-1", "--add-label=b-home", "--remove-label=b-work", "--json"],
    ]);
    expect(plan({ op: "bucket", id: "t-4", bucket: "b-work" })).toEqual([
      ["update", "t-4", "--add-label=b-work", "--remove-label=b-home", "--json"],
    ]);
  });

  test("dependencies and delete", () => {
    expect(plan({ op: "dep-add", id: "t-1", dependsOn: "t-3" })).toEqual([
      ["dep", "add", "t-1", "--depends-on=t-3", "--type=blocks", "--json"],
    ]);
    expect(plan({ op: "dep-remove", id: "t-1", dependsOn: "t-3" })).toEqual([
      ["dep", "remove", "t-1", "t-3", "--json"],
    ]);
    expect(plan({ op: "delete", id: "t-1" })).toEqual([["delete", "t-1", "--force", "--json"]]);
    expect(plan({ op: "delete", id: "t-1", withChildren: true })).toEqual([
      ["delete", "t-1", "t-1.1", "t-1.1.1", "--force", "--json"],
    ]);
  });
});

function backendWith(responses: Record<string, Partial<SpawnResult>>, files: Record<string, string> = {}) {
  const calls: { cmd: string[]; cwd: string; env?: Record<string, string> }[] = [];
  let watcher: ((path: string | null) => void) | undefined;
  const runtime = fakeRuntime({
    readTextFile: async (p) => files[p] ?? null,
    spawn: async (cmd, opts) => {
      calls.push({ cmd, cwd: opts.cwd, env: opts.env });
      const key = cmd.slice(1, 3).join(" ");
      const res = responses[key] ?? responses[cmd[1] ?? ""] ?? { stdout: "[]" };
      return { code: 0, stdout: "", stderr: "", ...res };
    },
    watch: (_dir, onEvent) => {
      watcher = onEvent;
      return () => (watcher = undefined);
    },
  });
  const backend = new BdCliBackend({ runtime, beadsDir: "/db/", bucketPrefix: "b-", debounceMs: 5 });
  return { backend, calls, files, fire: (p: string | null) => watcher?.(p) };
}

describe("BdCliBackend", () => {
  test("runs bd in beadsDir with non-interactive env", async () => {
    const { backend, calls } = backendWith({ list: { stdout: JSON.stringify([{ id: "t-1", title: "a" }]) } });
    expect((await backend.loadAll()).map((b) => b.id)).toEqual(["t-1"]);
    expect(calls[0]).toEqual({
      cmd: ["bd", "list", "--all", "-n", "0", "--json"],
      cwd: "/db/",
      env: { BD_NON_INTERACTIVE: "1", NO_COLOR: "1" },
    });
  });

  test("a text edit is rejected when bd's value differs from base", async () => {
    const { backend, calls } = backendWith({
      list: { stdout: JSON.stringify([{ id: "t-1", title: "a", notes: "theirs" }]) },
    });
    const m: Mutation = { op: "text", id: "t-1", field: "notes", value: "mine", base: "old" };
    const err = await backend.write(m, view).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackendError);
    expect((err as BackendError).toApiError()).toMatchObject({ code: "conflict", current: { notes: "theirs" } });
    expect(calls.map((c) => c.cmd[1])).toEqual(["list"]);
  });

  test("a text edit with a matching base writes and returns bd's record as a patch", async () => {
    const { backend, calls } = backendWith({
      list: { stdout: JSON.stringify([{ id: "t-1", title: "a", notes: "old" }]) },
      update: {
        stdout: JSON.stringify([{ id: "t-1", title: "a", notes: "mine", updated_at: "2026-03-03T00:00:00Z" }]),
      },
    });
    const res = await backend.write({ op: "text", id: "t-1", field: "notes", value: "mine", base: "old" }, view);
    expect(calls.map((c) => c.cmd.slice(1))).toEqual([
      ["list", "--all", "--id", "t-1", "-n", "0", "--json"],
      ["update", "t-1", "--notes=mine", "--json"],
    ]);
    expect(res.patches[0]).toMatchObject({ id: "t-1", notes: "mine", updated_at: "2026-03-03T00:00:00Z" });
    expect(res.patches[0]).not.toHaveProperty("parent");
  });

  test("bd refusals map to error codes", async () => {
    const stderr =
      'Error updating t-3: issue already claimed\n{"error":"x","failed":[{"id":"t-3","error":"already assigned to \\"alex\\""}]}';
    const { backend } = backendWith({ update: { code: 1, stderr } });
    const err = (await backend
      .write({ op: "status", id: "t-3", status: "in_progress" }, view)
      .catch((e) => e)) as BackendError;
    expect(err.toApiError()).toEqual({ code: "claimed", message: 'already assigned to "alex"' });
  });

  test("delete reports every deleted id", async () => {
    const { backend } = backendWith({ delete: { stdout: "{}" } });
    const res = await backend.write({ op: "delete", id: "t-1", withChildren: true }, view);
    expect(res.deleted).toEqual(["t-1", "t-1.1", "t-1.1.1"]);
  });

  test("a missing bd binary is a bd_failed error", async () => {
    const runtime = fakeRuntime({
      spawn: async () => {
        throw new Error("ENOENT");
      },
    });
    const backend = new BdCliBackend({ runtime, beadsDir: "/db", bucketPrefix: "b-", bin: "nope-bd" });
    expect(((await backend.loadAll().catch((e) => e)) as Error).message).toContain("cannot run nope-bd");
  });

  test("watch fires only when the Dolt manifest changed since the last load", async () => {
    const manifest = "/db/.beads/embeddeddolt/demo/.dolt/noms/manifest";
    const files = { "/db/.beads/metadata.json": JSON.stringify({ dolt_database: "demo" }), [manifest]: "v1" };
    const { backend, fire } = backendWith({}, files);
    let changes = 0;
    backend.watch(() => changes++);
    await backend.loadAll();
    fire("last-touched");
    fire("embeddeddolt/demo/.dolt/noms/abc");
    await Bun.sleep(20);
    expect(changes).toBe(0); // a read (e.g. bd show) touched files but wrote nothing
    files[manifest] = "v2";
    fire("embeddeddolt/demo/.dolt/noms/manifest");
    fire("embeddeddolt/demo/.dolt/noms/xyz");
    await Bun.sleep(20);
    expect(changes).toBe(1); // debounced into one
  });

  test("without an embedded Dolt manifest, watch falls back to last-touched", async () => {
    const { backend, fire } = backendWith({});
    let changes = 0;
    backend.watch(() => changes++);
    fire("something-else");
    await Bun.sleep(20);
    expect(changes).toBe(0);
    fire("last-touched");
    await Bun.sleep(20);
    expect(changes).toBe(1);
  });
});
