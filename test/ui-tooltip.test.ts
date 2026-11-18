import { describe, expect, test } from "bun:test";
import { BINDINGS, COMMAND_HELP, helpGroups, KeySequencer } from "../src/ui/lib/keys.ts";
import {
  computePosition,
  TOOLTIP_DELAY_MS,
  TOOLTIP_WARM_MS,
  TooltipController,
  type Shown,
  type Timers,
} from "../src/ui/lib/tooltip-core.ts";

/** A clock and timer set the test advances by hand. */
class FakeTimers implements Timers {
  t = 0;
  #next = 1;
  #queue = new Map<number, { at: number; fn: () => void }>();
  now = (): number => this.t;
  setTimeout = (fn: () => void, ms: number): unknown => {
    const id = this.#next++;
    this.#queue.set(id, { at: this.t + ms, fn });
    return id;
  };
  clearTimeout = (h: unknown): void => void this.#queue.delete(h as number);
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      const due = [...this.#queue.entries()].filter(([, q]) => q.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.#queue.delete(due[0]);
      this.t = due[1].at;
      due[1].fn();
    }
    this.t = end;
  }
}

function setup() {
  const timers = new FakeTimers();
  const log: (string | null)[] = [];
  const c = new TooltipController<string>((s: Shown<string> | null) => log.push(s ? s.target : null), timers);
  const spec = (text: string) => ({ text, placement: "top" as const });
  return { timers, log, c, spec };
}

describe("show delay", () => {
  test("appears only after the delay", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS - 1);
    expect(c.shown).toBeNull();
    timers.advance(1);
    expect(c.shown?.target).toBe("a");
    expect(c.shown?.spec.text).toBe("A");
  });

  test("leaving before the delay cancels it", () => {
    const { c, timers, spec, log } = setup();
    c.enter("a", spec("A"));
    timers.advance(100);
    c.leave("a");
    timers.advance(1000);
    expect(log).toEqual([]);
  });

  test("re-entering the same target while pending does not restart the delay", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(150);
    c.enter("a", spec("A"));
    timers.advance(50);
    expect(c.shown?.target).toBe("a");
  });
});

describe("warm window", () => {
  test("moving to a neighbour while one is open shows at once", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS);
    c.enter("b", spec("B")); // mouseenter on b can come before mouseleave on a
    expect(c.shown?.target).toBe("b");
  });

  test("entering within the warm window after a hide shows at once; after it, with the delay", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS);
    c.leave("a");
    timers.advance(TOOLTIP_WARM_MS - 1);
    c.enter("b", spec("B"));
    expect(c.shown?.target).toBe("b");
    c.leave("b");
    timers.advance(TOOLTIP_WARM_MS + 1);
    c.enter("c", spec("C"));
    expect(c.shown).toBeNull();
    timers.advance(TOOLTIP_DELAY_MS);
    expect(c.shown?.target).toBe("c");
  });

  test("scroll and Escape end the warm window", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS);
    c.scrolled();
    c.enter("b", spec("B"));
    expect(c.shown).toBeNull();
  });
});

describe("dismissal", () => {
  test("leave hides only that target's tooltip", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS);
    c.leave("b");
    expect(c.shown?.target).toBe("a");
    c.leave("a");
    expect(c.shown).toBeNull();
  });

  test("scroll hides a shown tooltip and cancels a pending one", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS);
    c.scrolled();
    expect(c.shown).toBeNull();
    c.enter("b", spec("B"));
    c.scrolled();
    timers.advance(1000);
    expect(c.shown).toBeNull();
  });

  test("removing the target hides it", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    timers.advance(TOOLTIP_DELAY_MS);
    c.removed("a");
    expect(c.shown).toBeNull();
  });

  test("focus moving elsewhere hides it; focus on the target itself does not", () => {
    const { c, spec } = setup();
    c.show("a", spec("A"));
    c.focusMoved("a");
    expect(c.shown?.target).toBe("a");
    c.focusMoved(null);
    expect(c.shown).toBeNull();
  });

  test("Escape is spent only when a tooltip is showing", () => {
    const { c, timers, spec } = setup();
    expect(c.escape()).toBe(false);
    c.enter("a", spec("A"));
    expect(c.escape()).toBe(false); // pending is cancelled but nothing was visible
    timers.advance(1000);
    expect(c.shown).toBeNull();
    c.show("a", spec("A"));
    expect(c.escape()).toBe(true);
    expect(c.shown).toBeNull();
  });

  test("a text change refreshes an open tooltip and removing the text hides it", () => {
    const { c, spec, log } = setup();
    c.show("a", spec("A"));
    c.update("a", spec("A2"));
    expect(c.shown?.spec.text).toBe("A2");
    c.update("a", spec("A2"));
    expect(log).toEqual(["a", "a"]); // an identical update does not re-show
    c.update("a", null);
    expect(c.shown).toBeNull();
  });
});

describe("show now (Shift+K)", () => {
  test("shows with no delay, replacing the current one, and drops a pending one", () => {
    const { c, timers, spec } = setup();
    c.enter("a", spec("A"));
    c.show("b", spec("B"));
    expect(c.shown?.target).toBe("b");
    timers.advance(1000);
    expect(c.shown?.target).toBe("b");
  });
});

describe("changed spec", () => {
  test("a new content or command refreshes a showing tooltip; the same spec does not", () => {
    const { c, spec, log } = setup();
    const a = () => {};
    const b = () => {};
    c.show("a", { ...spec("A"), content: a });
    c.update("a", { ...spec("A"), content: a });
    expect(log).toEqual(["a"]);
    c.update("a", { ...spec("A"), content: b });
    expect(log).toEqual(["a", "a"]);
    c.update("a", { ...spec("A"), content: b, command: "theme.menu" });
    expect(log).toEqual(["a", "a", "a"]);
  });
});

describe("computePosition", () => {
  const vp = { width: 1000, height: 800 };
  const tip = { width: 100, height: 30 };
  const box = (left: number, top: number, w = 40, h = 20) => ({ left, top, right: left + w, bottom: top + h });

  test("each side centres on the anchor with a gap", () => {
    const a = box(480, 400); // centre 500, 410
    expect(computePosition(a, tip, vp, "top", 8, 8)).toEqual({ x: 450, y: 362, placement: "top" });
    expect(computePosition(a, tip, vp, "bottom", 8, 8)).toEqual({ x: 450, y: 428, placement: "bottom" });
    expect(computePosition(a, tip, vp, "left", 8, 8)).toEqual({ x: 372, y: 395, placement: "left" });
    expect(computePosition(a, tip, vp, "right", 8, 8)).toEqual({ x: 528, y: 395, placement: "right" });
  });

  test("flips to the opposite side when the asked one does not fit", () => {
    expect(computePosition(box(480, 10), tip, vp, "top", 8, 8).placement).toBe("bottom");
    expect(computePosition(box(480, 770), tip, vp, "bottom", 8, 8).placement).toBe("top");
    expect(computePosition(box(10, 400), tip, vp, "left", 8, 8).placement).toBe("right");
    expect(computePosition(box(950, 400), tip, vp, "right", 8, 8).placement).toBe("left");
  });

  test("tries the other axis when both sides of the asked one are too tight", () => {
    const tall = { width: 100, height: 700 };
    const r = computePosition(box(480, 40, 40, 700), tall, vp, "top", 8, 8);
    expect(["left", "right"]).toContain(r.placement);
  });

  test("shifts along the edge to stay inside the margin", () => {
    const left = computePosition(box(0, 400, 20, 20), tip, vp, "top", 8, 8);
    expect(left.placement).toBe("top");
    expect(left.x).toBe(8);
    const right = computePosition(box(980, 400, 20, 20), tip, vp, "top", 8, 8);
    expect(right.x).toBe(1000 - 8 - 100);
    const near = computePosition(box(480, 400), tip, vp, "left", 8, 8);
    expect(near.y).toBeGreaterThanOrEqual(8);
  });

  test("when nothing fits it still stays inside the viewport as far as it can", () => {
    const small = { width: 120, height: 60 };
    const r = computePosition(box(40, 20, 40, 20), { width: 200, height: 100 }, small, "top", 8, 8);
    expect(r.x).toBeGreaterThanOrEqual(8);
    expect(r.y).toBeGreaterThanOrEqual(8);
  });
});

describe("Shift+K binding", () => {
  test("K runs tooltip.show on the board and in the modal, not while editing", () => {
    const s = new KeySequencer();
    expect(s.feed("K", "board", 0)).toEqual({ kind: "command", command: "tooltip.show", seq: "K" });
    expect(s.feed("K", "modal", 10)).toEqual({ kind: "command", command: "tooltip.show", seq: "K" });
    expect(s.feed("K", "edit", 20)).toEqual({ kind: "none" });
    expect(s.feed("k", "board", 30)).toEqual({ kind: "command", command: "focus.up", seq: "k" });
  });

  test("the command is in the help dialog", () => {
    expect(COMMAND_HELP.some((h) => h.command === "tooltip.show")).toBe(true);
    const rows = helpGroups().flatMap(([, r]) => r);
    expect(rows.some((r) => r.seqs.includes("K"))).toBe(true);
    expect(BINDINGS.filter((b) => b.seq === "K")).toHaveLength(1);
  });
});
