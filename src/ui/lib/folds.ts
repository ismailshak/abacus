/**
 * Fold state for subtask groups, and the row filtering it drives. A group is
 * (parent, lane), keyed `<parentId>:<laneKey>` (see nesting.ts); folding hides that
 * lane's subtasks only. Backlog groups start folded, every other lane's start open, and
 * only the user's overrides are stored. Pure; unit tested in test/ui-folds.test.ts.
 */
import type { LaneRow } from "./nesting.ts";

/** The user's choices: group key to folded (true) or open (false). Groups not listed use the default. */
export type FoldOverrides = Readonly<Record<string, boolean>>;

/** Whether a lane's groups start folded. */
export const defaultFolded = (laneKey: string): boolean => laneKey === "backlog";

export function isFolded(overrides: FoldOverrides, group: string, laneKey: string): boolean {
  return group in overrides ? overrides[group] === true : defaultFolded(laneKey);
}

/** Overrides read back from storage: anything that is not an object of booleans is dropped. */
export function parseFolds(raw: unknown): FoldOverrides {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, boolean] => typeof e[1] === "boolean"));
}

/** `overrides` with every group in `groups` set to folded (true) or open (false). */
export function withFolds(overrides: FoldOverrides, groups: readonly string[], folded: boolean): FoldOverrides {
  return { ...overrides, ...Object.fromEntries(groups.map((g) => [g, folded])) };
}

export interface GroupInfo {
  /** Subtasks of the parent in this lane (all of them, hidden or not). */
  count: number;
  folded: boolean;
}

/**
 * The rows a lane renders and its groups' state. A folded group loses its subtask rows; its
 * head (the parent card, or the header row) stays and is where focus goes.
 */
export function foldRows(
  rows: readonly LaneRow[],
  laneKey: string,
  overrides: FoldOverrides,
): { visible: LaneRow[]; groups: Map<string, GroupInfo> } {
  const groups = new Map<string, GroupInfo>();
  for (const r of rows) {
    if (r.group === null) continue;
    const g = groups.get(r.group) ?? { count: 0, folded: isFolded(overrides, r.group, laneKey) };
    if (r.kind === "card" && r.sub) g.count++;
    groups.set(r.group, g);
  }
  const visible = rows.filter((r) => !(r.kind === "card" && r.sub && r.group !== null && groups.get(r.group)?.folded));
  return { visible, groups };
}

/** Maps a drop slot's index in `rows` to the index in `visible`: before the next row that is shown. */
export function visibleSlot(rows: readonly LaneRow[], visible: readonly LaneRow[], at: number): number {
  for (let i = at; i < rows.length; i++) {
    const j = visible.indexOf(rows[i] as LaneRow);
    if (j >= 0) return j;
  }
  return visible.length;
}
