import { describe, expect, test } from "bun:test";
import { BackendError } from "../src/server/beads/backend.ts";
import { BdCliBackend, planCommands, refusalCode } from "../src/server/beads/bd-cli.ts";
import type { SpawnResult } from "../src/server/runtime.ts";
import type { Bead, Mutation } from "../src/shared/types.ts";
import { bead, fakeRuntime, ID_BUCKETS, LABEL_BUCKETS } from "./support/fakes.ts";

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

const plan = (m: Mutation) => planCommands(m, view, LABEL_BUCKETS).map((c) => c.args);

describe("planCommands", () => {
  test("status: bd refusals and forced moves", () => {
    expect(plan({ op: "status", id: "t-3", status: "in_progress", force: true })).toEqual([
      ["update", "t-3", "--assignee=", "--force", "--json"],
      ["update", "t-3", "--claim", "--json"],
    ]);
    expect(plan({ op: "status", id: "t-1", status: "closed", reason: "done", force: true })).toEqual([
      ["close", "t-1", "--reason=done", "--force", "--json"],
    ]);
  });

  // Every move between the default lanes' statuses (Backlog = open, deferred,
  // blocked; In Progress; Review; Done = closed) onto each lane's write status.
  describe("status: every lane move", () => {
    const from = (status: string, extra: Partial<Bead> = {}) =>
      new Map([["x", bead("x", { status, ...(status === "closed" ? { close_reason: "finished" } : {}), ...extra })]]);
    const move = (status: string, to: string, extra: Partial<Bead> = {}, force = false) =>
      planCommands(
        { op: "status", id: "x", status: to, ...(force ? { force } : {}) },
        from(status, extra),
        LABEL_BUCKETS,
      ).map((c) => ({ args: c.args.slice(2, -1), ...(c.undo ? { undo: c.undo.slice(2, -1) } : {}) }));
    const reopen = { args: [], undo: ["--reason=finished", "--force"] };
    const toOpen = (status: string) => ({ args: ["--status=open"], undo: [`--status=${status}`] });
    const claim = { args: ["--claim"] };
    const close = { args: [] };
    const set = (s: string) => ({ args: [`--status=${s}`] });

    const table: [string, string, { args: string[]; undo?: string[] }[]][] = [
      ["open", "in_progress", [claim]],
      ["open", "review", [set("review")]],
      ["open", "closed", [close]],
      ["deferred", "open", [set("open")]],
      ["deferred", "in_progress", [toOpen("deferred"), claim]],
      ["deferred", "review", [set("review")]],
      ["deferred", "closed", [close]],
      ["blocked", "open", [set("open")]],
      ["blocked", "in_progress", [toOpen("blocked"), claim]],
      ["blocked", "review", [set("review")]],
      ["blocked", "closed", [close]],
      ["in_progress", "open", [set("open")]],
      ["in_progress", "in_progress", []],
      ["in_progress", "review", [set("review")]],
      ["in_progress", "closed", [close]],
      ["review", "open", [set("open")]],
      ["review", "in_progress", [toOpen("review"), claim]],
      ["review", "closed", [close]],
      ["closed", "open", [reopen]],
      ["closed", "in_progress", [reopen, claim]],
      ["closed", "review", [reopen, set("review")]],
      ["closed", "closed", []],
    ];
    for (const [a, b, steps] of table) test(`${a} -> ${b}`, () => expect(move(a, b)).toEqual(steps));

    test("only the final step lacks an undo, so a refusal can be rolled back", () => {
      for (const [a, b] of table) {
        const steps = move(a, b);
        expect(steps.slice(0, -1).every((s) => "undo" in s)).toBe(true);
      }
    });

    test("taking over someone else's bead clears the assignee after leaving the old status", () => {
      expect(move("review", "in_progress", { assignee: "alex" }, true)).toEqual([
        toOpen("review"),
        { args: ["--assignee=", "--force"], undo: ["--assignee=alex", "--force"] },
        claim,
      ]);
      expect(move("in_progress", "in_progress", { assignee: "alex" }, true)).toEqual([
        toOpen("in_progress"),
        { args: ["--assignee=", "--force"], undo: ["--assignee=alex", "--force"] },
        claim,
      ]);
      expect(move("closed", "in_progress", { assignee: "alex" }, true)).toEqual([
        reopen,
        { args: ["--assignee=", "--force"], undo: ["--assignee=alex", "--force"] },
        claim,
      ]);
    });

    describe("allowOthersBeadStatusChanges", () => {
      const keep = (status: string, extra: Partial<Bead>, force = false, me = "sam") =>
        planCommands(
          { op: "status", id: "x", status: "in_progress", ...(force ? { force } : {}) },
          from(status, extra),
          LABEL_BUCKETS,
          { me, allowOthersBeadStatusChanges: true },
        ).map((c) => ({ args: c.args.slice(2, -1), ...(c.undo ? { undo: c.undo.slice(2, -1) } : {}) }));
      const alex = { assignee: "alex" };

      test("someone else's bead moves to in_progress without a claim, keeping their assignee", () => {
        for (const s of ["open", "deferred", "blocked", "review"]) expect(keep(s, alex)).toEqual([set("in_progress")]);
        expect(keep("closed", alex)).toEqual([reopen, set("in_progress")]);
        expect(keep("in_progress", alex)).toEqual([]);
      });

      test("someone else's bead closes with --force, keeping the reason", () => {
        const close = (status: string, extra: Partial<Bead>, others: Bead[] = [], force = false) =>
          planCommands(
            { op: "status", id: "x", status: "closed", reason: "done", ...(force ? { force } : {}) },
            new Map([bead("x", { status, ...extra }), ...others].map((b) => [b.id, b])),
            LABEL_BUCKETS,
            { me: "sam", allowOthersBeadStatusChanges: true },
          ).map((c) => c.args.slice(0, -1));
        for (const s of ["open", "in_progress", "review"])
          expect(close(s, alex)).toEqual([["close", "x", "--reason=done", "--force"]]);
        expect(close("open", { assignee: "sam" })).toEqual([["close", "x", "--reason=done"]]);
        expect(close("open", {})).toEqual([["close", "x", "--reason=done"]]);
        // Closed blockers and children don't count.
        const done = { status: "closed" };
        const deps = { dependencies: [{ depends_on_id: "b", type: "blocks" as const }] };
        expect(close("open", { ...alex, ...deps }, [bead("b", done), bead("c", { ...done, parent: "x" })])).toEqual([
          ["close", "x", "--reason=done", "--force"],
        ]);
        // Open ones keep bd's refusal: a status update, never a forced close.
        expect(close("open", { ...alex, ...deps }, [bead("b")])).toEqual([["update", "x", "--status=closed"]]);
        expect(close("open", alex, [bead("c", { parent: "x" })])).toEqual([["update", "x", "--status=closed"]]);
        // Close anyway still forces.
        expect(close("open", alex, [bead("c", { parent: "x" })], true)).toEqual([
          ["close", "x", "--reason=done", "--force"],
        ]);
      });

      test("an unset me counts every assignee as someone else", () => {
        expect(keep("open", alex, false, "")).toEqual([set("in_progress")]);
      });

      test("unassigned beads and my own are still claimed", () => {
        expect(keep("open", {})).toEqual([claim]);
        expect(keep("review", { assignee: "sam" })).toEqual([toOpen("review"), claim]);
        expect(keep("closed", {})).toEqual([reopen, claim]);
      });

      test("take over still clears their assignee and claims", () => {
        expect(keep("review", alex, true)).toEqual([
          toOpen("review"),
          { args: ["--assignee=", "--force"], undo: ["--assignee=alex", "--force"] },
          claim,
        ]);
      });

      test("off by default: someone else's bead is claimed, and bd refuses it", () => {
        expect(move("open", "in_progress", alex)).toEqual([claim]);
        expect(move("open", "closed", alex)).toEqual([close]);
      });
    });

    test("command verbs", () => {
      const verbs = (s: string, t: string) =>
        planCommands({ op: "status", id: "x", status: t }, from(s), LABEL_BUCKETS).map((c) => c.args[0]);
      expect(verbs("closed", "in_progress")).toEqual(["reopen", "update"]);
      expect(verbs("review", "closed")).toEqual(["close"]);
      expect(
        planCommands(
          { op: "status", id: "x", status: "open" },
          from("closed", { close_reason: null }),
          LABEL_BUCKETS,
        )[0]?.undo,
      ).toEqual(["close", "x", "--force", "--json"]);
    });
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

  test("bucket swap ignores labels that are not buckets in id mode or with an empty prefix", () => {
    const view = new Map([["t-1", bead("t-1", { labels: ["b-work", "x"] })]]);
    for (const buckets of [ID_BUCKETS, { ...LABEL_BUCKETS, prefix: "" }]) {
      expect(planCommands({ op: "bucket", id: "t-1", bucket: "b-home" }, view, buckets).map((c) => c.args)).toEqual([
        ["update", "t-1", "--add-label=b-home", "--json"],
      ]);
    }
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
  const backend = new BdCliBackend({ runtime, beadsDir: "/db/", buckets: LABEL_BUCKETS, debounceMs: 5 });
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

  test("a refused claim after leaving the old status puts the status back", async () => {
    const reviewView = new Map([["r-1", bead("r-1", { status: "review", assignee: "alex" })]]);
    const calls: string[][] = [];
    const runtime = fakeRuntime({
      spawn: async (cmd) => {
        calls.push(cmd.slice(1));
        if (cmd.includes("--claim"))
          return {
            code: 1,
            stdout: "",
            stderr: '{"error":"x","failed":[{"id":"r-1","error":"issue already claimed by alex"}]}',
          };
        return { code: 0, stdout: "[]", stderr: "" };
      },
    });
    const backend = new BdCliBackend({ runtime, beadsDir: "/db", buckets: LABEL_BUCKETS });
    const err = (await backend
      .write({ op: "status", id: "r-1", status: "in_progress" }, reviewView)
      .catch((e) => e)) as BackendError;
    expect(err.toApiError()).toEqual({ code: "claimed", message: "issue already claimed by alex" });
    expect(calls).toEqual([
      ["update", "r-1", "--status=open", "--json"],
      ["update", "r-1", "--claim", "--json"],
      ["update", "r-1", "--status=review", "--json"],
    ]);
  });

  test("undo runs last step first and a failed undo is reported", async () => {
    const closedView = new Map([
      ["c-1", bead("c-1", { status: "closed", close_reason: "finished", assignee: "alex" })],
    ]);
    const calls: string[][] = [];
    const runtime = fakeRuntime({
      spawn: async (cmd) => {
        calls.push(cmd.slice(1));
        if (cmd.includes("--claim")) return { code: 1, stdout: "", stderr: "Error: claim refused" };
        if (cmd[1] === "close") return { code: 1, stdout: "", stderr: "Error: close refused" };
        return { code: 0, stdout: "[]", stderr: "" };
      },
    });
    const backend = new BdCliBackend({ runtime, beadsDir: "/db", buckets: LABEL_BUCKETS });
    const err = (await backend
      .write({ op: "status", id: "c-1", status: "in_progress", force: true }, closedView)
      .catch((e) => e)) as BackendError;
    expect(err.message).toBe("claim refused (and undoing the earlier steps failed: close refused)");
    expect(calls.slice(3)).toEqual([
      ["update", "c-1", "--assignee=alex", "--force", "--json"],
      ["close", "c-1", "--reason=finished", "--force", "--json"],
    ]);
  });

  test("refusal codes", () => {
    expect(refusalCode("issue already claimed by alex")).toBe("claimed");
    expect(refusalCode("cannot close blocked issue t-1 (use --force to override)")).toBe("blocked");
    expect(refusalCode('cannot close t-1: assignee is "alex", actor is "me"; reclaim or use --force to override')).toBe(
      "blocked",
    );
    expect(refusalCode("issue not claimable: status review")).toBe("bd_failed");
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
    const backend = new BdCliBackend({ runtime, beadsDir: "/db", buckets: LABEL_BUCKETS, bin: "nope-bd" });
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

describe("BdCliBackend.check", () => {
  function checker(opts: { dir?: string[] | Error; spawn?: Partial<SpawnResult> | Error; bin?: string }) {
    const calls: { cmd: string[]; cwd: string }[] = [];
    const runtime = fakeRuntime({
      env: (n) => (n === "PATH" ? "/usr/bin:/bin" : undefined),
      listDir: async () => {
        if (opts.dir instanceof Error) throw opts.dir;
        return opts.dir ?? [".beads"];
      },
      spawn: async (cmd, o) => {
        calls.push({ cmd, cwd: o.cwd });
        if (opts.spawn instanceof Error) throw opts.spawn;
        return { code: 0, stdout: "bd version 1.0.0", stderr: "", ...opts.spawn };
      },
    });
    const backend = new BdCliBackend({ runtime, beadsDir: "/db", buckets: LABEL_BUCKETS, bin: opts.bin });
    return { backend, calls };
  }

  test("no problems when .beads is there and bd runs; bd runs from home, not beadsDir", async () => {
    const { backend, calls } = checker({});
    expect(await backend.check()).toEqual([]);
    expect(calls).toEqual([{ cmd: ["bd", "--version"], cwd: "/h" }]);
  });

  test("a beadsDir without .beads (or missing) is named", async () => {
    const { backend } = checker({ dir: ["notes.md"] });
    expect(await backend.check()).toEqual([
      "/db has no .beads directory; beadsDir must be the directory that holds .beads",
    ]);
  });

  test("an unreadable beadsDir says why", async () => {
    const { backend } = checker({ dir: new Error("EACCES: permission denied") });
    expect(await backend.check()).toEqual(["cannot read /db: EACCES: permission denied"]);
  });

  test("a bd that cannot start names the binary and the PATH it was looked up on", async () => {
    const { backend } = checker({ spawn: new Error("Executable not found in $PATH"), bin: "bd" });
    expect(await backend.check()).toEqual([
      "cannot run bd (Executable not found in $PATH). Install bd, or set ABACUS_BD to its full path. " +
        "PATH is /usr/bin:/bin",
    ]);
  });

  test("a bd that fails --version gives its message", async () => {
    const { backend } = checker({ spawn: { code: 1, stdout: "", stderr: "Error: broken install" } });
    expect((await backend.check())[0]).toStartWith("bd --version failed: ");
  });
});
