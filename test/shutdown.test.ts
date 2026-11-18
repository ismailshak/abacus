import { describe, expect, test } from "bun:test";
import { createShutdown } from "../src/server/shutdown.ts";
import { deferred } from "./support/fakes.ts";

function setup(drainMs = 20) {
  const calls: string[] = [];
  const idle = deferred<void>();
  const exited = deferred<number>();
  const shutdown = createShutdown({
    stop: () => calls.push("stop"),
    idle: () => idle.promise,
    exit: (code) => {
      calls.push(`exit ${code}`);
      exited.resolve(code);
    },
    drainMs,
  });
  return { calls, idle, exited, shutdown };
}

describe("createShutdown", () => {
  test("stops the store, waits for the queue to drain, then exits 0", async () => {
    const { calls, idle, exited, shutdown } = setup(5000);
    shutdown.signal();
    await Promise.resolve();
    expect(calls).toEqual(["stop"]);
    idle.resolve();
    expect(await exited.promise).toBe(0);
    expect(calls).toEqual(["stop", "exit 0"]);
  });

  test("exits after the drain bound when the queue is stuck", async () => {
    const { calls, exited, shutdown } = setup(20);
    const t0 = performance.now();
    void shutdown.graceful();
    expect(await exited.promise).toBe(0);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(15);
    expect(calls).toEqual(["stop", "exit 0"]);
  });

  test("a second signal exits at once, without waiting for the drain", async () => {
    const { calls, shutdown } = setup(60_000);
    shutdown.signal();
    shutdown.signal();
    expect(calls).toEqual(["stop", "exit 0"]);
  });

  test("graceful() is idempotent and a failing idle still exits", async () => {
    const calls: string[] = [];
    const shutdown = createShutdown({
      stop: () => calls.push("stop"),
      idle: () => Promise.reject(new Error("boom")),
      exit: (c) => calls.push(`exit ${c}`),
    });
    await Promise.all([shutdown.graceful(), shutdown.graceful()]);
    expect(calls).toEqual(["stop", "exit 0"]);
  });
});
