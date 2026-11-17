/**
 * Subtask nesting, Jira-style. A subtask is a bead whose parent is a non-epic
 * bead that is not itself a subtask (one level only); epic children are never
 * grouped. Pure; unit tested in test/ui-board.test.ts.
 *
 * Grouping is per lane: a group is (parent, lane), the parent card followed by
 * its subtasks in that lane, or a header row followed by them when the parent
 * is somewhere else (another lane, out of the Done window, deferred and
 * hidden, filtered out).
 */
import type { Bead } from "../../shared/types.ts";

/** The group a row belongs to: `<parentId>:<laneKey>`. */
export const groupKey = (parentId: string, laneKey: string): string => `${parentId}:${laneKey}`;

/** The key of a header row, also its data-flip id. */
export const headerKey = (parentId: string, laneKey: string): string => `hdr:${parentId}:${laneKey}`;

/** The parent a header key stands for, or null when `id` is not a header key. A bead id never starts with "hdr:". */
export function headerParent(id: string): string | null {
  if (!id.startsWith("hdr:")) return null;
  const end = id.lastIndexOf(":");
  return end > 3 ? id.slice(4, end) : null;
}

export type LaneRow =
  | {
      kind: "card";
      bead: Bead;
      /** Rendered nested under its group's head. */
      sub: boolean;
      /** The group this card heads (it has subtasks in this lane) or belongs to; null for a plain card. */
      group: string | null;
    }
  | {
      kind: "header";
      /** headerKey(parentId, laneKey) */
      key: string;
      parentId: string;
      laneKey: string;
      group: string;
    };

/** The parent a subtask nests under, or null when `b` is not a subtask. */
export function nestParent(b: Bead, byId: ReadonlyMap<string, Bead>): Bead | null {
  const p = b.parent === null ? undefined : byId.get(b.parent);
  if (!p || p.issue_type === "epic") return null;
  const gp = p.parent === null ? undefined : byId.get(p.parent);
  return gp && gp.issue_type !== "epic" ? null : p;
}

/**
 * Regroup a lane's beads, already in sort order. `items` is the same beads in
 * display order (every card, no headers); `rows` is what the lane renders.
 * A group sits where its parent sorts; a header group sits where its
 * highest-sorted subtask does. Inside a group subtasks keep sort order.
 */
export function groupLane(
  sorted: readonly Bead[],
  laneKey: string,
  byId: ReadonlyMap<string, Bead>,
): { items: Bead[]; rows: LaneRow[] } {
  const inLane = new Set(sorted.map((b) => b.id));
  const parents = new Map<Bead, Bead | null>(sorted.map((b) => [b, nestParent(b, byId)]));
  const subs = new Map<string, Bead[]>();
  for (const [b, p] of parents) {
    if (!p) continue;
    const list = subs.get(p.id);
    if (list) list.push(b);
    else subs.set(p.id, [b]);
  }

  const items: Bead[] = [];
  const rows: LaneRow[] = [];
  const pushSubs = (parentId: string): void => {
    for (const bead of subs.get(parentId) ?? []) {
      items.push(bead);
      rows.push({ kind: "card", bead, sub: true, group: groupKey(parentId, laneKey) });
    }
  };
  const placed = new Set<string>();
  for (const b of sorted) {
    const p = parents.get(b) ?? null;
    if (!p) {
      items.push(b);
      rows.push({ kind: "card", bead: b, sub: false, group: subs.has(b.id) ? groupKey(b.id, laneKey) : null });
      pushSubs(b.id);
    } else if (!inLane.has(p.id) && !placed.has(p.id)) {
      placed.add(p.id);
      rows.push({
        kind: "header",
        key: headerKey(p.id, laneKey),
        parentId: p.id,
        laneKey,
        group: groupKey(p.id, laneKey),
      });
      pushSubs(p.id);
    }
  }
  return { items, rows };
}

/**
 * Where a drop slot goes in `rows`, given `itemIndex` (the dragged card's
 * index among the lane's cards, from dropIndex). The slot sits before that
 * card, but stays outside a header group the dragged card does not join: when
 * the row before it is a header for a different parent, the slot goes before
 * the header.
 */
export function slotRowIndex(rows: readonly LaneRow[], itemIndex: number, parentId: string | null): number {
  let cards = 0;
  let at = rows.length;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]?.kind !== "card") continue;
    if (cards++ === itemIndex) {
      at = i;
      break;
    }
  }
  const prev = rows[at - 1];
  return prev?.kind === "header" && prev.parentId !== parentId ? at - 1 : at;
}
