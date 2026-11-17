import { describe, expect, test } from "bun:test";
import type { Rect } from "../src/ui/lib/graph/layout.ts";
import {
  fitView,
  MAX_ZOOM,
  MIN_ZOOM,
  moveFocus,
  reveal,
  WHEEL_GESTURE_MS,
  wheelIntent,
  zoomAt,
  type WheelSample,
} from "../src/ui/lib/graph/nav.ts";

const r = (x: number, y: number, w = 100, h = 40): Rect => ({ x, y, w, h });

describe("moveFocus", () => {
  //        root
  //   a     b     c
  //      d           e (lower, far right)
  const nodes = new Map<string, Rect>([
    ["root", r(200, 0)],
    ["a", r(0, 100)],
    ["b", r(200, 100)],
    ["c", r(400, 100)],
    ["d", r(100, 200)],
    ["e", r(700, 260)],
  ]);

  test("left and right stay in the row", () => {
    expect(moveFocus("b", "right", nodes)).toBe("c");
    expect(moveFocus("b", "left", nodes)).toBe("a");
    expect(moveFocus("a", "left", nodes)).toBeNull();
  });

  test("right leaves the row only when nothing is beside it", () => {
    expect(moveFocus("c", "right", nodes)).toBe("e");
  });

  test("down goes to the nearest row, then the closest node in it", () => {
    expect(moveFocus("root", "down", nodes)).toBe("b");
    expect(moveFocus("a", "down", nodes)).toBe("d");
    expect(moveFocus("b", "up", nodes)).toBe("root");
    expect(moveFocus("e", "down", nodes)).toBeNull();
  });

  test("ties go to the smaller id", () => {
    const tie = new Map<string, Rect>([
      ["m", r(100, 0)],
      ["z", r(0, 100)],
      ["y", r(200, 100)],
    ]);
    expect(moveFocus("m", "down", tie)).toBe("y");
  });

  test("an unknown start gives null", () => {
    expect(moveFocus("nope", "down", nodes)).toBeNull();
  });
});

describe("view transforms", () => {
  test("fitView fits both directions and centres", () => {
    const wide = fitView(2000, 500, 1000, 800, 0);
    expect(wide.k).toBe(0.5);
    expect(wide.x).toBe(0);
    expect(wide.y).toBe((800 - 250) / 2);
    const tall = fitView(500, 4000, 1000, 800, 0);
    expect(tall.k).toBe(0.2);
    expect(tall.x).toBe((1000 - 100) / 2);
  });

  test("fitView never zooms a small graph past 1, and clamps tiny fits", () => {
    expect(fitView(200, 100, 1000, 800).k).toBe(1);
    expect(fitView(100000, 100, 1000, 800).k).toBe(MIN_ZOOM);
  });

  test("zoomAt keeps the point under the pointer still", () => {
    const v = { x: 30, y: -20, k: 0.8 };
    const z = zoomAt(v, 1.5, 400, 300);
    const world = { x: (400 - v.x) / v.k, y: (300 - v.y) / v.k };
    expect(world.x * z.k + z.x).toBeCloseTo(400);
    expect(world.y * z.k + z.y).toBeCloseTo(300);
    expect(zoomAt({ x: 0, y: 0, k: 1.9 }, 2, 0, 0).k).toBe(MAX_ZOOM);
  });

  test("reveal pans the least to bring a node on screen", () => {
    const v = { x: 0, y: 0, k: 1 };
    expect(reveal(v, r(100, 100), 1000, 800)).toEqual(v);
    const right = reveal(v, r(1000, 100), 1000, 800, 48);
    expect(right.x).toBe(1000 - 48 - 1100);
    expect(right.y).toBe(0);
    const above = reveal(v, r(100, -200), 1000, 800, 48);
    expect(above.y).toBe(248);
  });

  test("reveal centres a node too big to fit", () => {
    const v = reveal({ x: 0, y: 0, k: 2 }, r(0, 0, 600, 40), 1000, 800, 48);
    expect(v.x).toBe(500 - 600);
  });
});

describe("wheelIntent", () => {
  const w = (o: Partial<WheelSample>): WheelSample => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, ...o });

  test("a mouse wheel zooms: line deltas, or 120-step legacy deltas", () => {
    expect(wheelIntent(w({ deltaY: 3, deltaMode: 1 }), null, 0)).toBe("zoom");
    expect(wheelIntent(w({ deltaY: 100, wheelDeltaY: -120 }), null, 0)).toBe("zoom");
    expect(wheelIntent(w({ deltaY: 4, wheelDeltaY: -240 }), null, 0)).toBe("zoom");
  });

  test("a pinch (ctrlKey) zooms, even inside a pan gesture", () => {
    expect(wheelIntent(w({ deltaY: 2.5, ctrlKey: true }), { intent: "pan", at: 0 }, 10)).toBe("zoom");
  });

  test("a two-finger scroll pans: sideways movement, or small uneven deltas", () => {
    expect(wheelIntent(w({ deltaX: 3, deltaY: 1 }), null, 0)).toBe("pan");
    expect(wheelIntent(w({ deltaY: 7, wheelDeltaY: -21 }), null, 0)).toBe("pan");
    expect(wheelIntent(w({ deltaY: 2.5 }), null, 0)).toBe("pan");
    expect(wheelIntent(w({ deltaY: 100 }), null, 0)).toBe("zoom");
  });

  test("events within one gesture keep its intent; a pause starts a new one", () => {
    const notch = w({ deltaY: 40, wheelDeltaY: -120 });
    expect(wheelIntent(notch, { intent: "pan", at: 0 }, WHEEL_GESTURE_MS - 1)).toBe("pan");
    expect(wheelIntent(notch, { intent: "pan", at: 0 }, WHEEL_GESTURE_MS)).toBe("zoom");
  });
});
