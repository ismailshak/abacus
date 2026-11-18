import { describe, expect, test } from "bun:test";
import type { CommandEntry, MenuSpec } from "../src/ui/lib/menu-spec.ts";
import {
  MENU_MARGIN,
  SUBMENU_OVERLAP,
  TYPE_AHEAD_MS,
  fromSpec,
  hasChecks,
  nextIndex,
  placeMenu,
  placeSubmenu,
  selectable,
  typeAhead,
  typeAheadWord,
  type MenuItem,
} from "../src/ui/lib/popup-menu.ts";

const VIEW = { width: 1000, height: 800 };
const SIZE = { width: 200, height: 300 };

const act = (label: string, more: Partial<Extract<MenuItem, { kind: "action" }>> = {}): MenuItem => ({
  kind: "action",
  label,
  run: () => {},
  ...more,
});
const sep: MenuItem = { kind: "separator" };

describe("placeMenu", () => {
  test("opens with its corner at the pointer when it fits", () => {
    expect(placeMenu({ x: 100, y: 120 }, SIZE, VIEW)).toEqual({ x: 100, y: 120 });
  });

  test("flips left when it would overflow the right edge", () => {
    expect(placeMenu({ x: 900, y: 120 }, SIZE, VIEW)).toEqual({ x: 700, y: 120 });
  });

  test("flips up when it would overflow the bottom edge", () => {
    expect(placeMenu({ x: 100, y: 700 }, SIZE, VIEW)).toEqual({ x: 100, y: 400 });
  });

  test("clamps inside the margin when flipping is not enough", () => {
    expect(placeMenu({ x: 150, y: 250 }, { width: 200, height: 790 }, VIEW)).toEqual({ x: 150, y: MENU_MARGIN });
    expect(placeMenu({ x: 2, y: 2 }, SIZE, VIEW)).toEqual({ x: MENU_MARGIN, y: MENU_MARGIN });
  });
});

describe("placeSubmenu", () => {
  const row = (left: number, right: number, top = 100) => ({ left, right, top, bottom: top + 26 });

  test("opens to the right, tucked over the parent's edge, its first row level with the parent's row", () => {
    expect(placeSubmenu(row(100, 300), SIZE, VIEW, 5)).toEqual({ side: "right", x: 300 - SUBMENU_OVERLAP, y: 95 });
  });

  test("flips left when the right has no room", () => {
    expect(placeSubmenu(row(700, 900), SIZE, VIEW, 5)).toEqual({
      side: "left",
      x: 700 + SUBMENU_OVERLAP - 200,
      y: 95,
    });
  });

  test("keeps opening left once an ancestor has, while there is room", () => {
    expect(placeSubmenu(row(400, 600), SIZE, VIEW, 5, "left").side).toBe("left");
  });

  test("takes the roomier side when neither fits, then clamps", () => {
    const wide = { width: 600, height: 100 };
    const placed = placeSubmenu(row(300, 500), wide, VIEW, 5);
    expect(placed.side).toBe("right");
    expect(placed.x).toBe(VIEW.width - MENU_MARGIN - 600);
    expect(placeSubmenu(row(600, 800), wide, VIEW, 5).side).toBe("left");
  });

  test("clamps vertically near the bottom", () => {
    expect(placeSubmenu(row(100, 300, 700), SIZE, VIEW, 5).y).toBe(VIEW.height - MENU_MARGIN - 300);
  });
});

describe("nextIndex", () => {
  const items = [act("A"), sep, act("B", { disabled: true }), act("C"), act("D")];

  test("steps down and up, skipping separators and disabled rows", () => {
    expect(nextIndex(items, 0, 1)).toBe(3);
    expect(nextIndex(items, 3, -1)).toBe(0);
  });

  test("wraps at the ends", () => {
    expect(nextIndex(items, 4, 1)).toBe(0);
    expect(nextIndex(items, 0, -1)).toBe(4);
  });

  test("from nothing highlighted, Down lands on the first row and Up on the last", () => {
    expect(nextIndex(items, -1, 1)).toBe(0);
    expect(nextIndex(items, -1, -1)).toBe(4);
  });

  test("-1 when nothing is selectable", () => {
    expect(nextIndex([sep, act("X", { disabled: true })], -1, 1)).toBe(-1);
    expect(nextIndex([], -1, 1)).toBe(-1);
  });
});

describe("typeAhead", () => {
  const items = [act("Copy ID"), act("Close"), sep, act("Cut", { disabled: true }), act("Copy link"), act("Delete")];

  test("jumps to the first row starting with the letter, ignoring case", () => {
    expect(typeAhead(items, "d", -1)).toBe(5);
    expect(typeAhead(items, "C", -1)).toBe(0);
  });

  test("the same letter again steps through the rows that share it, skipping disabled ones", () => {
    expect(typeAhead(items, "cc", 0)).toBe(1);
    expect(typeAhead(items, "ccc", 1)).toBe(4);
    expect(typeAhead(items, "cccc", 4)).toBe(0);
  });

  test("a longer word stays on the current row while it still matches", () => {
    expect(typeAhead(items, "co", 0)).toBe(0);
    expect(typeAhead(items, "copy l", 0)).toBe(4);
  });

  test("-1 when nothing matches", () => {
    expect(typeAhead(items, "z", 0)).toBe(-1);
    expect(typeAhead(items, "", 0)).toBe(-1);
  });
});

describe("typeAheadWord", () => {
  test("appends within the window, starts afresh after it", () => {
    expect(typeAheadWord("c", 1000, "o", 1000 + TYPE_AHEAD_MS)).toBe("co");
    expect(typeAheadWord("c", 1000, "o", 1001 + TYPE_AHEAD_MS)).toBe("o");
  });
});

describe("fromSpec", () => {
  const cmd = (label: string, more: Partial<CommandEntry> = {}): CommandEntry => ({
    kind: "command",
    command: `x.${label}`,
    seq: label[0] ?? "",
    label,
    key: label[0] ?? "",
    ...more,
  });

  test("maps commands, separators and submenus; choosing runs onPick with the entry", () => {
    const picked: string[] = [];
    const spec: MenuSpec = [
      cmd("Open"),
      { kind: "separator" },
      { kind: "submenu", label: "Move", items: [cmd("Ready", { checked: true }), cmd("Done", { checked: false })] },
    ];
    const items = fromSpec(spec, (e) => picked.push(e.command));
    expect(items.map((i) => i.kind)).toEqual(["action", "separator", "submenu"]);

    const open = items[0];
    if (open?.kind !== "action") throw new Error("expected an action");
    expect(open.label).toBe("Open");
    expect(open.keys).toBe("O");
    expect("checked" in open).toBe(false);

    const move = items[2];
    if (move?.kind !== "submenu") throw new Error("expected a submenu");
    expect(move.items.map((i) => (i.kind === "action" ? i.checked : null))).toEqual([true, false]);
    expect(hasChecks(move.items)).toBe(true);
    expect(hasChecks(items)).toBe(false);

    open.run();
    const ready = move.items[0];
    if (ready?.kind === "action") ready.run();
    expect(picked).toEqual(["x.Open", "x.Ready"]);
  });

  test("selectable: not separators, not disabled", () => {
    expect(selectable(act("A"))).toBe(true);
    expect(selectable(act("A", { disabled: true }))).toBe(false);
    expect(selectable(sep)).toBe(false);
    expect(selectable(undefined)).toBe(false);
  });
});
