/**
 * Keyboard focus in the needs-attention drawer, over the columns' row ids. Pure.
 *
 * A focus names a column and a row, plus the row's key (AttentionRow.key, the bead id
 * except in Waiting on): the same bead can sit in two columns (overdue and stale), and
 * the key lets focus follow a row when the lists change under it.
 */

export interface DrawerFocus {
  col: number;
  row: number;
  id: string;
}

export type DrawerCols = readonly (readonly string[])[];

function at(cols: DrawerCols, col: number, row: number): DrawerFocus | null {
  const ids = cols[col];
  if (!ids || ids.length === 0) return null;
  const r = Math.max(0, Math.min(ids.length - 1, row));
  return { col, row: r, id: ids[r] as string };
}

/** The first row of the first column that has any, or null when every column is empty. */
export function firstFocus(cols: DrawerCols): DrawerFocus | null {
  for (let c = 0; c < cols.length; c++) {
    const f = at(cols, c, 0);
    if (f) return f;
  }
  return null;
}

/** Up or down within the column, stopping at either end; "first" and "last" jump there. */
export function moveInColumn(cols: DrawerCols, f: DrawerFocus, move: 1 | -1 | "first" | "last"): DrawerFocus {
  const len = cols[f.col]?.length ?? 0;
  const row = move === "first" ? 0 : move === "last" ? len - 1 : f.row + move;
  return at(cols, f.col, row) ?? f;
}

/** To the next column with rows in `dir`, keeping the row position (clamped to that column). Stays put at the edge. */
export function moveAcross(cols: DrawerCols, f: DrawerFocus, dir: 1 | -1): DrawerFocus {
  for (let c = f.col + dir; c >= 0 && c < cols.length; c += dir) {
    const next = at(cols, c, f.row);
    if (next) return next;
  }
  return f;
}

/**
 * Where focus goes after the columns change: the same bead in the same column if it is still there,
 * else the same position in that column, else the nearest column with rows, else nothing.
 */
export function refocus(cols: DrawerCols, f: DrawerFocus | null): DrawerFocus | null {
  if (f === null) return firstFocus(cols);
  const row = cols[f.col]?.indexOf(f.id) ?? -1;
  if (row >= 0) return { col: f.col, row, id: f.id };
  const same = at(cols, f.col, f.row);
  if (same) return same;
  for (let d = 1; d < cols.length; d++) {
    const near = at(cols, f.col - d, f.row) ?? at(cols, f.col + d, f.row);
    if (near) return near;
  }
  return null;
}
