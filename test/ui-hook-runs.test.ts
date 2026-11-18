import { describe, expect, test } from "bun:test";
import type { HookEvent } from "../src/shared/types.ts";
import { applyHookEvent, failureSummary, noteFrom, removeNote, setRetrying } from "../src/ui/lib/hook-runs.ts";

const ok = (runId: string, extra: Partial<HookEvent> = {}): HookEvent =>
  ({ type: "hook", runId, hook: "Sync", beadId: "t-1", ok: true, ...extra }) as HookEvent;
const fail = (runId: string, extra: Record<string, unknown> = {}): HookEvent => ({
  type: "hook",
  runId,
  hook: "Sync",
  beadId: "t-1",
  ok: false,
  code: 1,
  timedOut: false,
  stderr: "bad",
  message: "exited with code 1",
  ...extra,
});

describe("applyHookEvent", () => {
  test("new runs are added in order", () => {
    const list = applyHookEvent(applyHookEvent([], fail("a")), ok("b"));
    expect(list.map((n) => [n.runId, n.ok])).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });

  test("a successful retry replaces the failure it retried (and only that one)", () => {
    const list = applyHookEvent(applyHookEvent(applyHookEvent([], fail("a")), fail("c")), ok("b", { retryOf: "a" }));
    expect(list.map((n) => [n.runId, n.ok])).toEqual([
      ["b", true],
      ["c", false],
    ]);
  });

  test("a failed retry replaces the failure in place with the new run's details", () => {
    const retrying = setRetrying(applyHookEvent([], fail("a")), "a", true);
    expect(retrying[0]?.retrying).toBe(true);
    const list = applyHookEvent(retrying, fail("b", { retryOf: "a", timedOut: true, code: -1 }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ runId: "b", timedOut: true, retrying: false });
  });

  test("a retry whose original is gone is just added", () => {
    expect(applyHookEvent([], ok("b", { retryOf: "gone" })).map((n) => n.runId)).toEqual(["b"]);
  });
});

test("failureSummary distinguishes timeout, exit code and spawn failure", () => {
  expect(failureSummary(noteFrom(fail("a", { timedOut: true, code: -1 })))).toBe("timed out");
  expect(failureSummary(noteFrom(fail("a")))).toBe("exit code 1");
  expect(failureSummary(noteFrom(fail("a", { code: -1, message: "spawn x ENOENT" })))).toBe("spawn x ENOENT");
});

test("removeNote", () => {
  expect(removeNote(applyHookEvent([], fail("a")), "a")).toEqual([]);
});

test("noteFrom keeps a success's summary, and has none for a failure", () => {
  expect(noteFrom(ok("a", { summary: "PROJ-1 already Done" } as Partial<HookEvent>)).summary).toBe(
    "PROJ-1 already Done",
  );
  expect(noteFrom(ok("a")).summary).toBe("");
  expect(noteFrom(fail("a")).summary).toBe("");
});
