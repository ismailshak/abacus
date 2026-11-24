/**
 * The logic of the app's own pop-up menus, with no DOM: the items a menu holds, where it and its
 * submenus go (open at the pointer or beside a row, flip when they would overflow, clamp inside the
 * window), which row the arrow keys land on (through list-nav.ts), and type-ahead.
 * popup-menu.svelte.ts holds the open menu; PopupMenu.svelte draws it and handles the mouse and
 * keys. Unit tested in test/ui-popup-menu.test.ts.
 */
import type { CommandEntry, MenuEntry, MenuSpec } from "./menu-spec.ts";
import { step, type ListNav } from "./list-nav.ts";
import type { Box, Size } from "./tooltip-core.ts";

export type { Box, Size } from "./tooltip-core.ts";

export interface Point {
  x: number;
  y: number;
}

/** A row that does something when chosen. */
export interface ActionItem {
  kind: "action";
  label: string;
  /** Its keys, as a keys.ts sequence ("d d", "m 3"), shown as key caps at the row's end. */
  keys?: string;
  /** Set for a row with a check mark (true: checked). */
  checked?: boolean;
  disabled?: boolean;
  run: () => void;
}

export interface SubmenuItem {
  kind: "submenu";
  label: string;
  items: MenuItem[];
  disabled?: boolean;
}

export interface SeparatorItem {
  kind: "separator";
}

export type MenuItem = ActionItem | SubmenuItem | SeparatorItem;

/** How long the pointer rests on a submenu's row before the submenu opens. */
export const SUBMENU_DELAY_MS = 160;
/**
 * How long an open submenu stays when the pointer moves onto another row of its parent, so a
 * diagonal path to the submenu can cross other rows without closing it.
 */
export const SUBMENU_GRACE_MS = 280;
/** Letters typed within this long of each other make one type-ahead word. */
export const TYPE_AHEAD_MS = 900;
/** The chosen row's blink before the menu closes, as macOS does. */
export const FLASH_MS = 140;
/** The least gap kept between a menu and the window's edges. */
export const MENU_MARGIN = 6;
/** How far a submenu tucks over its parent's edge. */
export const SUBMENU_OVERLAP = 3;

/** A MenuSpec from the command registry as menu items; choosing one calls `onPick` with its entry. */
export function fromSpec(spec: MenuSpec, onPick: (entry: CommandEntry) => void): MenuItem[] {
  return spec.map((entry: MenuEntry): MenuItem => {
    switch (entry.kind) {
      case "separator":
        return { kind: "separator" };
      case "submenu":
        return { kind: "submenu", label: entry.label, items: fromSpec(entry.items, onPick) };
      case "command": {
        const item: ActionItem = { kind: "action", label: entry.label, keys: entry.seq, run: () => onPick(entry) };
        if (entry.checked !== undefined) item.checked = entry.checked;
        return item;
      }
    }
  });
}

/** Whether the keys and the pointer can land on `item`: not a separator, not disabled. */
export function selectable(item: MenuItem | undefined): boolean {
  return item !== undefined && item.kind !== "separator" && !item.disabled;
}

/** Whether a menu needs a check-mark column: some row in it can show one. */
export function hasChecks(items: readonly MenuItem[]): boolean {
  return items.some((i) => i.kind === "action" && i.checked !== undefined);
}

/** How the keys move through a menu's rows (list-nav.ts): wrapping, over the selectable ones only. */
export function menuNav(items: readonly MenuItem[]): ListNav {
  return { count: items.length, wrap: true, selectable: (i) => selectable(items[i]) };
}

/**
 * The next selectable row from `from` in direction `dir`, wrapping at the ends. `from` outside the
 * list (-1: nothing highlighted) starts from the near end, so Down lands on the first row and Up on
 * the last. -1 when nothing is selectable.
 */
export function nextIndex(items: readonly MenuItem[], from: number, dir: 1 | -1): number {
  return step(menuNav(items), from, dir);
}

/** The type-ahead word after typing `key` at `now`: appended within TYPE_AHEAD_MS of the last letter, else a new word. */
export function typeAheadWord(word: string, lastAt: number, key: string, now: number): string {
  return now - lastAt <= TYPE_AHEAD_MS ? word + key : key;
}

/**
 * The row type-ahead jumps to: the first selectable row whose label starts with `word`, looking
 * after the current row so the same letter again steps through the rows that share it ("c", "c":
 * Copy ID, then Copy link). A longer word looks from the current row on, so it stays put while it
 * still matches. -1 when nothing matches.
 */
export function typeAhead(items: readonly MenuItem[], word: string, from: number): number {
  if (word === "") return -1;
  const first = word[0] ?? "";
  const repeated = [...word].every((c) => c === first);
  const needle = (repeated ? first : word).toLowerCase();
  const n = items.length;
  const start = repeated ? from + 1 : Math.max(from, 0);
  for (let step = 0; step < n; step++) {
    const i = (((start + step) % n) + n) % n;
    const item = items[i];
    if (item && item.kind !== "separator" && selectable(item) && item.label.toLowerCase().startsWith(needle)) return i;
  }
  return -1;
}

const clamp = (v: number, size: number, max: number, margin: number): number =>
  Math.max(margin, Math.min(v, max - margin - size));

/**
 * Where a menu of `size` opening at the pointer goes: its top-left corner at the point, flipped left
 * and/or up when it would overflow the window, then clamped `margin` inside it.
 */
export function placeMenu(at: Point, size: Size, viewport: Size, margin = MENU_MARGIN): Point {
  const x = at.x + size.width > viewport.width - margin ? at.x - size.width : at.x;
  const y = at.y + size.height > viewport.height - margin ? at.y - size.height : at.y;
  return { x: clamp(x, size.width, viewport.width, margin), y: clamp(y, size.height, viewport.height, margin) };
}

export type Side = "right" | "left";

/**
 * Where a submenu of `size` goes beside its parent menu. `parent` is the parent menu's box across
 * and its row's box down (left/right from the menu, top/bottom from the row). It opens on `prefer`'s
 * side (right, unless an ancestor already had to flip), flips when that would overflow, and takes the
 * roomier side when neither fits. `rowInset` is the distance from the submenu's top edge to its first
 * row, so that row lines up with the parent's. Clamped `margin` inside the window.
 */
export function placeSubmenu(
  parent: Box,
  size: Size,
  viewport: Size,
  rowInset: number,
  prefer: Side = "right",
  margin = MENU_MARGIN,
): Point & { side: Side } {
  const at: Record<Side, number> = {
    right: parent.right - SUBMENU_OVERLAP,
    left: parent.left + SUBMENU_OVERLAP - size.width,
  };
  const room: Record<Side, number> = {
    right: viewport.width - margin - (at.right + size.width),
    left: at.left - margin,
  };
  const other: Side = prefer === "right" ? "left" : "right";
  const side: Side =
    room[prefer] >= 0 ? prefer : room[other] >= 0 ? other : room[prefer] >= room[other] ? prefer : other;
  return {
    side,
    x: clamp(at[side], size.width, viewport.width, margin),
    y: clamp(parent.top - rowInset, size.height, viewport.height, margin),
  };
}
