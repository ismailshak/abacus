import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Mutation } from "../src/shared/types.ts";
import { indexGraph } from "../src/shared/graph.ts";
import type { BoardStore } from "../src/ui/lib/store.svelte.ts";
import { bead } from "./support/fakes.ts";

// toasts.svelte.ts uses runes, which bun test cannot compile, so the toast calls are recorded instead.
const toastLog: string[] = [];
mock.module("../src/ui/lib/toasts.svelte.ts", () => ({
  showToast: (m: string) => (toastLog.push(`show:${m}`), toastLog.length),
  updateToast: () => undefined,
  dismissToast: () => void toastLog.push("dismiss"),
}));

// Fake timers: the window ticks on setInterval and reads Date.now.
let now = 0;
let ticks: { fn: () => void; ms: number; live: boolean }[] = [];
const realNow = Date.now;
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
function advance(ms: number): void {
  const end = now + ms;
  while (now < end) {
    now = Math.min(end, now + 250);
    for (const t of ticks) if (t.live) t.fn();
  }
}

const { startDelete, undoDelete, flushDelete, hasPendingDelete, UNDO_MS } =
  await import("../src/ui/lib/pending-delete.svelte.ts");

/** A store with just the surface pending-delete uses; records holds, releases and sent mutations. */
function fakeStore(ids: string[]) {
  const beads = new Map(ids.map((id) => [id, bead(id)]));
  const events: string[] = [];
  const store = {
    beads,
    index: indexGraph(beads.values()),
    hold: (m: Mutation) => {
      events.push(`hold:${(m as { id: string }).id}`);
      return () => void events.push(`release:${(m as { id: string }).id}`);
    },
    mutate: async (m: Mutation) => {
      events.push(`send:${(m as { id: string }).id}`);
      return { ok: true };
    },
  };
  return { store: store as unknown as BoardStore, events };
}

describe("pending delete", () => {
  beforeEach(() => {
    flushDelete();
    now = 0;
    ticks = [];
    toastLog.length = 0;
    Date.now = () => now;
    globalThis.setInterval = ((fn: () => void, ms: number) => {
      const t = { fn, ms, live: true };
      ticks.push(t);
      return t;
    }) as unknown as typeof setInterval;
    globalThis.clearInterval = ((t: { live: boolean }) => void (t.live = false)) as unknown as typeof clearInterval;
  });

  afterAll(() => {
    Date.now = realNow;
    globalThis.setInterval = realSetInterval;
    globalThis.clearInterval = realClearInterval;
  });

  test("holds the bead, and sends the delete only when the window expires", () => {
    const { store, events } = fakeStore(["a"]);
    startDelete(store, "a");
    expect(hasPendingDelete()).toBe(true);
    advance(UNDO_MS - 1000);
    expect(events).toEqual(["hold:a"]);
    advance(1000);
    // The hold is released before the delete is sent.
    expect(events).toEqual(["hold:a", "release:a", "send:a"]);
    expect(hasPendingDelete()).toBe(false);
  });

  test("undo before expiry restores the bead and never sends", () => {
    const { store, events } = fakeStore(["a"]);
    startDelete(store, "a");
    advance(1000);
    expect(undoDelete()).toBe(true);
    expect(hasPendingDelete()).toBe(false);
    advance(UNDO_MS * 2);
    expect(events).toEqual(["hold:a", "release:a"]);
    expect(undoDelete()).toBe(false);
  });

  test("undo after expiry does nothing", () => {
    const { store, events } = fakeStore(["a"]);
    startDelete(store, "a");
    advance(UNDO_MS);
    expect(undoDelete()).toBe(false);
    expect(events.filter((e) => e.startsWith("send"))).toEqual(["send:a"]);
  });

  test("starting a second delete sends the first at once", () => {
    const { store, events } = fakeStore(["a", "b"]);
    startDelete(store, "a");
    advance(1000);
    startDelete(store, "b");
    expect(events).toEqual(["hold:a", "release:a", "send:a", "hold:b"]);
    advance(UNDO_MS);
    expect(events.filter((e) => e === "send:a")).toHaveLength(1);
    expect(events.at(-1)).toBe("send:b");
  });

  test("scheduling the same bead twice flushes the first window and sends once per window", () => {
    const { store, events } = fakeStore(["a"]);
    startDelete(store, "a");
    startDelete(store, "a");
    advance(UNDO_MS * 2);
    // The first window was flushed by the second start; the second then expires: one hold per window, no extra sends.
    expect(events.filter((e) => e === "send:a")).toHaveLength(2);
    expect(events.filter((e) => e.startsWith("hold"))).toHaveLength(2);
    expect(hasPendingDelete()).toBe(false);
  });

  test("a bead that does not exist is ignored", () => {
    const { store, events } = fakeStore(["a"]);
    startDelete(store, "zzz");
    expect(hasPendingDelete()).toBe(false);
    expect(events).toEqual([]);
  });

  test("flushDelete with nothing pending is a no-op", () => {
    expect(() => flushDelete()).not.toThrow();
    expect(hasPendingDelete()).toBe(false);
  });
});
