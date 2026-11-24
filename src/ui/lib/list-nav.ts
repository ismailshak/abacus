/**
 * Keyboard movement through a menu's or list's rows, with no DOM: which row the arrows, Home/End and
 * j/k land on, and which keys choose the highlighted row. FilterMenu, ThemeMenu, LinkMenu and
 * PopupMenu all read their keys through listKey and do the rest (Esc, submenus, type-ahead)
 * themselves. Unit tested in test/ui-list-nav.test.ts.
 */

export interface ListNav {
  /** How many rows. */
  count: number;
  /** Whether the keys can land on row `i` (default: every row). */
  selectable?: (i: number) => boolean;
  /** Moving past the last row goes to the first and back, as in a menu. Otherwise movement stops at the ends. */
  wrap?: boolean;
  /** j/k move too (and h/l along inline rows): for lists with no text field to type in. */
  vim?: boolean;
  /** Focus is in a text field: Home, End and Space are left to it. */
  typing?: boolean;
  /**
   * Whether row `i` sits beside its neighbours in one line, like a segmented control. Left/Right move
   * along such a run; Up/Down step over the run as one line.
   */
  inline?: (i: number) => boolean;
}

/** What a key does: highlight row `to`, or choose row `index` (-1 when nothing is highlighted). */
export type ListAction = { kind: "move"; to: number } | { kind: "choose"; index: number };

/**
 * The next selectable row from `from` in direction `dir`, or -1 when there is none. `from` outside the
 * list (-1: nothing highlighted) starts from the near end, so Down lands on the first row and Up on
 * the last.
 */
export function step(nav: ListNav, from: number, dir: 1 | -1): number {
  const n = nav.count;
  const ok = nav.selectable ?? (() => true);
  const start = from >= 0 && from < n ? from : dir > 0 ? -1 : n;
  for (let s = 1; s <= n; s++) {
    let i = start + dir * s;
    if (nav.wrap) i = ((i % n) + n) % n;
    else if (i < 0 || i >= n) return -1;
    if (ok(i)) return i;
  }
  return -1;
}

/** The first or last row of the inline run holding row `i`. */
function runEnd(nav: ListNav, i: number, dir: 1 | -1): number {
  const inline = nav.inline ?? (() => false);
  let j = i;
  while (j + dir >= 0 && j + dir < nav.count && inline(j + dir)) j += dir;
  return j;
}

/**
 * What `key` does in a list whose highlighted row is `active` (-1: none), or null when the list
 * leaves the key alone. A move with nowhere to go stays on `active` in a list, and gives -1 in a
 * wrapping menu with nothing selectable.
 */
export function listKey(key: string, active: number, nav: ListNav): ListAction | null {
  const move = (to: number): ListAction => ({ kind: "move", to: to >= 0 || nav.wrap ? to : active });
  const inRun = active >= 0 && active < nav.count && (nav.inline?.(active) ?? false);
  const vertical = (dir: 1 | -1): ListAction => move(step(nav, inRun ? runEnd(nav, active, dir) : active, dir));
  const along = (dir: 1 | -1): ListAction | null => {
    if (!inRun) return null;
    const next = active + dir;
    const ok = next >= 0 && next < nav.count && nav.inline?.(next) && (nav.selectable?.(next) ?? true);
    return move(ok ? next : active);
  };
  const vim = nav.vim && !nav.typing;
  switch (key) {
    case "ArrowDown":
      return vertical(1);
    case "ArrowUp":
      return vertical(-1);
    case "ArrowRight":
      return along(1);
    case "ArrowLeft":
      return along(-1);
    case "j":
      return vim ? vertical(1) : null;
    case "k":
      return vim ? vertical(-1) : null;
    case "l":
      return vim ? along(1) : null;
    case "h":
      return vim ? along(-1) : null;
    case "Home":
      return nav.typing ? null : move(step(nav, -1, 1));
    case "End":
      return nav.typing ? null : move(step(nav, -1, -1));
    case "Enter":
      return { kind: "choose", index: active };
    case " ":
      return nav.typing ? null : { kind: "choose", index: active };
  }
  return null;
}
