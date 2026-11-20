import { describe, expect, test } from "bun:test";
import { DEFAULT_HOOK_TIMEOUT_MS, laneFor, resolveHook } from "../src/shared/hooks.ts";
import { HookRunner, MAX_RUNS, summaryLine, tail } from "../src/server/hooks.ts";
import type { Config, Hook, Mutation, ServerEvent } from "../src/shared/types.ts";
import { bead, deferred, OK, recordingSpawn, fakeRuntime } from "./support/fakes.ts";

/** An inline lane set, so these tests don't follow the shipped defaults. */
const lanes: Config["board"]["lanes"] = [
  { key: "backlog", name: "Backlog", statuses: ["open", "deferred", "blocked"], write: "open", sort: "priority" },
  { key: "progress", name: "In Progress", statuses: ["in_progress"], write: "in_progress", sort: "started" },
  { key: "review", name: "Review", statuses: ["review"], write: "review", sort: "priority" },
  { key: "done", name: "Done", statuses: ["closed"], write: "closed", sort: "recent" },
];
const hook = (over: Partial<Hook> = {}): Hook => ({ event: "status-change", command: ["run"], ...over });
const move = (h: Hook, from: string, to: string, over: Partial<Parameters<typeof bead>[1]> = {}) =>
  resolveHook(
    h,
    0,
    bead("proj-abc12", { status: from, ...over }),
    bead("proj-abc12", { status: to, ...over }),
    lanes,
    "/h",
  );

describe("laneFor", () => {
  test("first lane whose statuses contain the status; none when absent", () => {
    expect(laneFor("blocked", lanes)?.key).toBe("backlog");
    expect(laneFor("in_progress", lanes)?.key).toBe("progress");
    expect(laneFor("mystery", lanes)).toBeUndefined();
  });
});

describe("resolveHook filters", () => {
  test("a hook with no filters runs for every real status change, and not for a non-change", () => {
    expect(move(hook(), "open", "in_progress")).not.toBeNull();
    expect(move(hook(), "open", "open")).toBeNull();
  });

  test("fromLane / toLane use lane keys; every filter given must match", () => {
    expect(move(hook({ toLane: ["progress"] }), "open", "in_progress")).not.toBeNull();
    expect(move(hook({ toLane: ["done"] }), "open", "in_progress")).toBeNull();
    expect(move(hook({ fromLane: ["backlog"], toLane: ["progress"] }), "open", "in_progress")).not.toBeNull();
    expect(move(hook({ fromLane: ["done"], toLane: ["progress"] }), "open", "in_progress")).toBeNull();
    // open -> blocked stays inside one lane: still a status change, but toLane/fromLane both "backlog".
    expect(move(hook({ fromLane: ["backlog"], toLane: ["backlog"] }), "open", "blocked")).not.toBeNull();
  });

  test("a status in no lane has no lane: lane filters do not match, placeholders are empty", () => {
    expect(move(hook({ toLane: ["progress", "done"] }), "open", "mystery")).toBeNull();
    const run = move(hook({ command: ["run", "[{lane}][{laneName}][{fromLane}]"] }), "mystery", "open");
    expect(run?.argv[1]).toBe("[backlog][Backlog][]");
  });

  test("fromStatus / toStatus", () => {
    expect(move(hook({ fromStatus: ["open"], toStatus: ["in_progress"] }), "open", "in_progress")).not.toBeNull();
    expect(move(hook({ fromStatus: ["blocked"] }), "open", "in_progress")).toBeNull();
    expect(move(hook({ toStatus: ["closed"] }), "open", "in_progress")).toBeNull();
  });

  test("match on id (default) and on external_ref; no match skips; omitted matches everything", () => {
    expect(move(hook({ match: "^proj-([a-z]+)(\\d+)$" }), "open", "closed")).not.toBeNull();
    expect(move(hook({ match: "^nope" }), "open", "closed")).toBeNull();
    expect(move(hook({ from: "external_ref", match: "^gh-(\\d+)$" }), "open", "closed")).toBeNull();
    expect(
      move(hook({ from: "external_ref", match: "^gh-(\\d+)$" }), "open", "closed", { external_ref: "gh-9" }),
    ).not.toBeNull();
  });
});

describe("resolveHook command, env and stdin", () => {
  const h = hook({
    name: "Sync",
    match: "^proj-([a-z]+)(\\d+)$",
    command: [
      "~/bin/sync",
      "{1:upper}-{2}",
      "{title}",
      "{status}",
      "{fromStatus}",
      "{lane}",
      "{fromLane}",
      "{laneName}",
      "{fromLaneName}",
      "{id}",
    ],
  });

  test("fills every placeholder and expands ~ in command[0] only", () => {
    const run = move(h, "open", "in_progress", { title: "Fix $(echo x); rm" });
    expect(run?.argv).toEqual([
      "/h/bin/sync",
      "ABC-12",
      "Fix $(echo x); rm",
      "in_progress",
      "open",
      "progress",
      "backlog",
      "In Progress",
      "Backlog",
      "proj-abc12",
    ]);
    expect(run?.hook).toBe("Sync");
    expect(run?.timeoutMs).toBe(DEFAULT_HOOK_TIMEOUT_MS);
    expect(move(hook({ command: ["run", "~/x"], timeoutMs: 7 }), "open", "closed")).toMatchObject({
      argv: ["run", "~/x"],
      timeoutMs: 7,
    });
  });

  test("the name defaults to hooks[<index>]", () => {
    expect(resolveHook(hook(), 3, bead("a"), bead("a", { status: "closed" }), lanes, "/h")?.hook).toBe("hooks[3]");
  });

  test("env and stdin JSON", () => {
    const run = move(h, "open", "in_progress")!;
    expect(run.env).toEqual({
      ABACUS_EVENT: "status-change",
      ABACUS_BEAD_ID: "proj-abc12",
      ABACUS_STATUS: "in_progress",
      ABACUS_FROM_STATUS: "open",
      ABACUS_LANE: "progress",
      ABACUS_FROM_LANE: "backlog",
    });
    const stdin = JSON.parse(run.stdin);
    expect(stdin).toMatchObject({
      event: "status-change",
      id: "proj-abc12",
      from: { status: "open", lane: "backlog" },
      to: { status: "in_progress", lane: "progress" },
      bead: { id: "proj-abc12", status: "in_progress" },
      groups: ["proj-abc12", "abc", "12"],
    });
    expect(JSON.parse(move(hook(), "open", "closed")!.stdin).groups).toEqual([]);
  });
});

describe("HookRunner", () => {
  const open = bead("proj-abc12");
  const moving = bead("proj-abc12", { status: "in_progress" });
  const status: Mutation = { op: "status", id: "proj-abc12", status: "in_progress" };

  function setup(hooks: Hook[], reply?: Parameters<typeof recordingSpawn>[0]) {
    const rec = recordingSpawn(reply);
    const events: ServerEvent[] = [];
    const runner = new HookRunner({
      runtime: fakeRuntime({ spawn: rec.spawn }),
      hooks,
      lanes,
      cwd: "/cfg",
      emit: (e) => events.push(e),
    });
    return { ...rec, events, runner };
  }

  test("spawns argv verbatim (no shell) in the config dir with env and stdin; reports success", async () => {
    const { runner, calls, events } = setup([hook({ command: ["run", "$(echo x); rm", "a b"] })]);
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toEqual(["run", "$(echo x); rm", "a b"]);
    expect(calls[0]?.opts.cwd).toBe("/cfg");
    expect(calls[0]?.opts.env?.ABACUS_BEAD_ID).toBe("proj-abc12");
    expect(JSON.parse(calls[0]?.opts.stdin ?? "").to.status).toBe("in_progress");
    expect(calls[0]?.opts.timeoutMs).toBe(30000);
    expect(events).toEqual([
      { type: "hook", runId: expect.any(String), hook: "hooks[0]", beadId: "proj-abc12", ok: true },
    ]);
  });

  test("a success carries the last non-empty stdout line as its summary", async () => {
    const { runner, events } = setup([hook()], () => ({
      code: 0,
      stdout: "fetching\n  PROJ-1: To Do -> In Progress  \n\n",
      stderr: "",
    }));
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    expect(events[0]).toMatchObject({ ok: true, summary: "PROJ-1: To Do -> In Progress" });
  });

  test("only status mutations that changed the status fire", async () => {
    const { runner, calls } = setup([hook()]);
    runner.onConfirmed({ op: "priority", id: "proj-abc12", priority: 0 }, open, open);
    runner.onConfirmed(status, open, open);
    runner.onConfirmed(status, undefined, moving);
    runner.onConfirmed(status, open, undefined);
    await runner.idle();
    expect(calls).toHaveLength(0);
  });

  test("all matching hooks run in config order; non-matching are skipped", async () => {
    const { runner, calls } = setup([
      hook({ command: ["a"] }),
      hook({ command: ["skip"], toLane: ["done"] }),
      hook({ command: ["c"] }),
    ]);
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    expect(calls.map((c) => c.cmd[0])).toEqual(["a", "c"]);
  });

  test("a non-zero exit is a failure with the stderr tail; it is logged", async () => {
    const logs: string[] = [];
    const rec = recordingSpawn(() => ({ code: 3, stdout: "", stderr: `${"x".repeat(5000)}boom` }));
    const events: ServerEvent[] = [];
    const runner = new HookRunner({
      runtime: fakeRuntime({ spawn: rec.spawn }),
      hooks: [hook({ name: "Sync" })],
      lanes,
      cwd: "/cfg",
      emit: (e) => events.push(e),
      log: (m) => logs.push(m),
    });
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    const ev = events[0];
    expect(ev).toMatchObject({ type: "hook", ok: false, code: 3, timedOut: false, message: "exited with code 3" });
    expect(ev?.type === "hook" && !ev.ok && ev.stderr.length).toBeLessThanOrEqual(2049);
    expect(ev?.type === "hook" && !ev.ok && ev.stderr.endsWith("boom")).toBe(true);
    expect(logs[0]).toContain('hook "Sync" for proj-abc12 failed: exited with code 3');
  });

  test("a timeout is reported distinctly from a non-zero exit", async () => {
    const { runner, events } = setup([hook({ timeoutMs: 50 })], () => ({
      code: -1,
      stdout: "",
      stderr: "",
      timedOut: true,
    }));
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    expect(events[0]).toMatchObject({ ok: false, code: -1, timedOut: true, message: "timed out after 50 ms" });
  });

  test("a spawn rejection is a failure with its message", async () => {
    const { runner, events } = setup([hook()], () => {
      throw new Error("spawn run ENOENT");
    });
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    expect(events[0]).toMatchObject({ ok: false, code: -1, timedOut: false, message: "spawn run ENOENT" });
  });

  test("runs are serial across events: a second move waits for the first", async () => {
    const gate = deferred<void>();
    const order: string[] = [];
    const { runner } = setup([hook({ command: ["run", "{status}"] })], async (c) => {
      order.push(`start ${c.cmd[1]}`);
      if (c.cmd[1] === "in_progress") await gate.promise;
      order.push(`end ${c.cmd[1]}`);
      return OK;
    });
    runner.onConfirmed(status, open, moving);
    runner.onConfirmed(status, moving, bead("proj-abc12", { status: "closed" }));
    await Bun.sleep(5);
    expect(order).toEqual(["start in_progress"]);
    gate.resolve();
    await runner.idle();
    expect(order).toEqual(["start in_progress", "end in_progress", "start closed", "end closed"]);
  });

  test("retry re-runs the same argv/env/stdin and names the original run", async () => {
    const results = [{ code: 1, stdout: "", stderr: "no" }, OK];
    const { runner, calls, events } = setup([hook({ command: ["run", "{id}"] })], () => results.shift() ?? OK);
    runner.onConfirmed(status, open, moving);
    await runner.idle();
    const failed = events[0] as Extract<ServerEvent, { type: "hook" }>;
    const next = runner.retry(failed.runId);
    expect(next).toEqual(expect.any(String));
    await runner.idle();
    expect(calls[1]).toEqual(calls[0]!);
    expect(events[1]).toMatchObject({ ok: true, runId: next, retryOf: failed.runId });
    expect(runner.retry("nope")).toBeNull();
  });

  test("only the most recent runs are kept for retry", async () => {
    const { runner, events } = setup([hook()]);
    for (let i = 0; i < MAX_RUNS + 1; i++) runner.onConfirmed(status, open, moving);
    await runner.idle();
    const first = events[0] as Extract<ServerEvent, { type: "hook" }>;
    const last = events.at(-1) as Extract<ServerEvent, { type: "hook" }>;
    expect(runner.retry(first.runId)).toBeNull();
    expect(runner.retry(last.runId)).not.toBeNull();
  });
});

test("tail keeps the end of long text", () => {
  expect(tail("abcdef", 3)).toBe("…def");
  expect(tail("abc", 3)).toBe("abc");
});

test("summaryLine is the last non-empty stdout line, trimmed and capped; empty when nothing was printed", () => {
  expect(summaryLine("a\n b \n\n")).toBe("b");
  expect(summaryLine("one\r\ntwo\r\n")).toBe("two");
  expect(summaryLine("")).toBe("");
  expect(summaryLine(" \n\n")).toBe("");
  expect(summaryLine("abcdef", 4)).toBe("abc…");
});
