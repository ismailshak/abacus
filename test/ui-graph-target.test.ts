import { describe, expect, test } from "bun:test";
import { GraphTarget, hoveredBead } from "../src/ui/lib/graph-target.ts";

const all = (): boolean => true;
const closed = (focused: string | null, exists: (id: string) => boolean = all) => ({
  openId: null,
  focused,
  exists,
});

describe("hoveredBead", () => {
  test("a card stands for itself, a group header for its parent, and no element for nothing", () => {
    expect(hoveredBead({ id: "a" })).toBe("a");
    expect(hoveredBead({ id: "hdr:p:ready", open: "p" })).toBe("p");
    expect(hoveredBead(null)).toBeNull();
    expect(hoveredBead({})).toBeNull();
  });
});

describe("GraphTarget.pick (which bead r opens the graph around)", () => {
  test("the open bead wins over the hovered and the focused card", () => {
    const t = new GraphTarget();
    t.hover("h", 10);
    expect(t.pick({ openId: "m", focused: "f", exists: all })).toBe("m");
  });

  test("with nothing hovered, the focused card", () => {
    expect(new GraphTarget().pick(closed("f"))).toBe("f");
    expect(new GraphTarget().pick(closed(null))).toBeNull();
  });

  test("the hovered card when the pointer moved after the focus did", () => {
    const t = new GraphTarget();
    t.focus(5);
    t.hover("h", 10);
    expect(t.pick(closed("f"))).toBe("h");
  });

  test("the focused card when the focus moved after the pointer did", () => {
    const t = new GraphTarget();
    t.hover("h", 10);
    t.focus(20);
    expect(t.pick(closed("f"))).toBe("f");
  });

  test("a tie goes to the pointer", () => {
    const t = new GraphTarget();
    t.focus(10);
    t.hover("h", 10);
    expect(t.pick(closed("f"))).toBe("h");
  });

  test("moving over a gap between cards hands r back to the focused card", () => {
    const t = new GraphTarget();
    t.hover("h", 10);
    t.hover(null, 11);
    expect(t.pick(closed("f"))).toBe("f");
  });

  test("leaving the board drops the hovered card", () => {
    const t = new GraphTarget();
    t.hover("h", 10);
    t.leave();
    expect(t.pick(closed("f"))).toBe("f");
  });

  test("after leaving, the next card hovered takes r back from the focus", () => {
    const t = new GraphTarget();
    t.hover("h", 10);
    t.leave();
    t.focus(15);
    t.hover("k", 20);
    expect(t.pick(closed("f"))).toBe("k");
  });

  test("a hovered card that has gone from the store falls back to the focused card", () => {
    const t = new GraphTarget();
    t.hover("gone", 10);
    expect(t.pick(closed("f", (id) => id !== "gone"))).toBe("f");
  });
});
