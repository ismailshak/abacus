/**
 * Pure board logic: which beads are cards, which lane each sits in, and the
 * order within a lane. No DOM, no Svelte; unit tested in test/ui-board.test.ts.
 */
import { openBlockers } from "../../shared/graph.ts";
import { isoSeconds } from "../../shared/mutations.ts";
import type { Bead, Config, Lane } from "../../shared/types.ts";
import { DAY_MS } from "./dates.ts";
import { groupLane, type LaneRow } from "./nesting.ts";

export interface BoardOptions {
  lanes: readonly Lane[];
  doneWindowDays: number;
  showEpicCards: boolean;
  showDeferred: boolean;
  /** ms since epoch; drives the Done window and defer dates. */
  now: number;
}

export function boardOptions(config: Config, showDeferred: boolean, now: number): BoardOptions {
  const { lanes, doneWindowDays, showEpicCards } = config.board;
  return { lanes, doneWindowDays, showEpicCards, showDeferred, now };
}

export const isEpic = (b: Pick<Bead, "issue_type">): boolean => b.issue_type === "epic";

/** Index of the lane showing a status: the first lane listing it, else the first lane. */
export function laneIndexFor(status: string, lanes: readonly Lane[]): number {
  const i = lanes.findIndex((l) => l.statuses.includes(status));
  return i < 0 ? 0 : i;
}

/** The lane that holds closed beads (writes "closed"), or -1. Only it gets the Done window. */
export function doneLaneIndex(lanes: readonly Lane[]): number {
  const byWrite = lanes.findIndex((l) => l.write === "closed");
  return byWrite >= 0 ? byWrite : lanes.findIndex((l) => l.statuses.includes("closed"));
}

/** Deferred: status "deferred", or a defer date still in the future. Closed beads never are. */
export function isDeferred(b: Pick<Bead, "status" | "defer_until">, now: number): boolean {
  if (b.status === "closed") return false;
  if (b.status === "deferred") return true;
  return b.defer_until !== null && Date.parse(b.defer_until) > now;
}

/** Closed within the last `days` days. */
export function inDoneWindow(b: Pick<Bead, "closed_at">, days: number, now: number): boolean {
  if (!b.closed_at) return false;
  return now - Date.parse(b.closed_at) <= days * DAY_MS;
}

/** Blocked: status "blocked", or an open "blocks" dependency. Returns the open blocker ids (may be empty for status-only). */
export function blockersOf(b: Bead, byId: ReadonlyMap<string, Bead>): { blocked: boolean; by: string[] } {
  if (b.status === "closed") return { blocked: false, by: [] };
  const by = openBlockers(b, byId);
  return { blocked: by.length > 0 || b.status === "blocked", by };
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Due date ascending, beads without one last. */
const byDue = (a: Bead, b: Bead): number =>
  a.due_at === b.due_at
    ? 0
    : a.due_at === null
      ? 1
      : b.due_at === null
        ? -1
        : Date.parse(a.due_at) - Date.parse(b.due_at);

/**
 * Comparator for a lane's `sort`:
 * - recent: most recently closed first.
 * - priority / started: deferred beads first (soonest defer date first), then
 *   priority, then due date (none last), then oldest (created_at, or
 *   started_at for "started").
 */
export function laneComparator(sort: Lane["sort"], now: number): (a: Bead, b: Bead) => number {
  if (sort === "recent") return (a, b) => cmp(b.closed_at ?? "", a.closed_at ?? "") || cmp(a.id, b.id);
  const since = (b: Bead) => (sort === "started" ? (b.started_at ?? b.created_at) : b.created_at);
  return (a, b) => {
    const da = isDeferred(a, now);
    const db = isDeferred(b, now);
    if (da !== db) return da ? -1 : 1;
    if (da) {
      const byDefer = cmp(a.defer_until ?? "", b.defer_until ?? "");
      if (byDefer) return byDefer;
    }
    return a.priority - b.priority || byDue(a, b) || cmp(since(a), since(b)) || cmp(a.id, b.id);
  };
}

export interface LaneView {
  lane: Lane;
  /** The lane's cards in display order: subtasks directly after their parent (or its header). Navigation and counts use this. */
  items: Bead[];
  /** What the lane renders: the same cards as `items`, in the same order, plus a header row where a group's parent is elsewhere. */
  rows: LaneRow[];
  /** Cards the lane would hold without the filter (equals items.length when there is none). */
  total: number;
}

/** A search or filter applied to the board. */
export interface BoardFilter {
  /** Keep only the beads this accepts. */
  match: (b: Bead) => boolean;
  /** A search is active: closed beads outside the Done window and deferred beads (even when hidden) are in scope. */
  widen: boolean;
}

export interface BoardView {
  lanes: LaneView[];
  /** Every bead by id, parents included whether or not they are cards (nesting looks parents up here). */
  byId: ReadonlyMap<string, Bead>;
  /** Deferred beads that would be cards, whether or not they are shown (only those the filter keeps). */
  deferredCount: number;
  /** Index of the lane that carries the deferred toggle (the lane for status "deferred"). */
  deferredLane: number;
  doneLane: number;
}

/** Would this bead be a card at all (ignoring the deferred toggle)? `widen` lifts the Done window. */
function eligible(b: Bead, opts: BoardOptions, done: number, widen: boolean): boolean {
  if (isEpic(b) && !opts.showEpicCards) return false;
  if (!widen && laneIndexFor(b.status, opts.lanes) === done && !inDoneWindow(b, opts.doneWindowDays, opts.now))
    return false;
  return true;
}

/** Would this bead be a card, before any filter? `widen` (a search) lifts the Done window and the deferred toggle. */
export function inScope(b: Bead, opts: BoardOptions, widen = false): boolean {
  if (!eligible(b, opts, doneLaneIndex(opts.lanes), widen)) return false;
  return widen || opts.showDeferred || !isDeferred(b, opts.now);
}

export function buildBoard(beads: Iterable<Bead>, opts: BoardOptions, filter: BoardFilter | null = null): BoardView {
  const done = doneLaneIndex(opts.lanes);
  const widen = filter?.widen ?? false;
  const all = [...beads];
  const byId = new Map(all.map((b) => [b.id, b]));
  const lanes: LaneView[] = opts.lanes.map((lane) => ({ lane, items: [], rows: [], total: 0 }));
  let deferredCount = 0;
  for (const b of all) {
    if (!eligible(b, opts, done, widen)) continue;
    const matched = !filter || filter.match(b);
    if (isDeferred(b, opts.now)) {
      if (matched) deferredCount++;
      if (!opts.showDeferred && !widen) continue;
    }
    const lv = lanes[laneIndexFor(b.status, opts.lanes)];
    if (!lv) continue;
    lv.total++;
    if (matched) lv.items.push(b);
  }
  for (const lv of lanes) {
    const grouped = groupLane(lv.items.sort(laneComparator(lv.lane.sort, opts.now)), lv.lane.key, byId);
    lv.items = grouped.items;
    lv.rows = grouped.rows;
  }
  return { lanes, byId, deferredCount, deferredLane: laneIndexFor("deferred", opts.lanes), doneLane: done };
}

/** The bead as it would look right after moving into `lane` (what the server's optimistic apply does to sort keys). */
export function asMovedTo(b: Bead, lane: Lane, now: number): Bead {
  const iso = isoSeconds(new Date(now));
  const status = lane.write;
  return {
    ...b,
    status,
    closed_at: status === "closed" ? (b.status === "closed" ? b.closed_at : iso) : null,
    started_at: status === "in_progress" ? (b.started_at ?? iso) : b.started_at,
  };
}

/**
 * Where a bead dropped into lane `to` would land, as an index into that lane's
 * items (display order). It is sorted into the lane and regrouped, so a subtask
 * lands inside its parent's group and a parent ahead of its subtasks.
 */
export function dropIndex(view: BoardView, b: Bead, to: number, now: number): number {
  const lv = view.lanes[to];
  if (!lv) return 0;
  const moved = asMovedTo(b, lv.lane, now);
  const compare = laneComparator(lv.lane.sort, now);
  const sorted = lv.items.filter((x) => x.id !== b.id).sort(compare);
  const i = sorted.findIndex((x) => compare(moved, x) < 0);
  sorted.splice(i < 0 ? sorted.length : i, 0, moved);
  return groupLane(sorted, lv.lane.key, view.byId).items.indexOf(moved);
}

/** Locate a card: [lane index, item index], or null when it is not on the board. */
export function findCard(view: BoardView, id: string | null): [number, number] | null {
  if (id === null) return null;
  for (let li = 0; li < view.lanes.length; li++) {
    const ci = view.lanes[li]?.items.findIndex((b) => b.id === id) ?? -1;
    if (ci >= 0) return [li, ci];
  }
  return null;
}

export type FocusMove = "down" | "up" | "first" | "last";

/** The id to focus after a move within the current lane, or null when nothing changes. */
export function moveWithinLane(view: BoardView, id: string | null, dir: FocusMove): string | null {
  const at = findCard(view, id);
  if (!at) return firstCard(view);
  const items = view.lanes[at[0]]?.items ?? [];
  const last = items.length - 1;
  const ci =
    dir === "down" ? Math.min(at[1] + 1, last) : dir === "up" ? Math.max(at[1] - 1, 0) : dir === "first" ? 0 : last;
  return items[ci]?.id ?? null;
}

/** The nearest non-empty lane in direction `dir` (-1 or 1), or -1. */
export function neighbourLane(view: BoardView, from: number, dir: -1 | 1): number {
  for (let li = from + dir; li >= 0 && li < view.lanes.length; li += dir) {
    if ((view.lanes[li]?.items.length ?? 0) > 0) return li;
  }
  return -1;
}

export function firstCard(view: BoardView): string | null {
  for (const lv of view.lanes) if (lv.items[0]) return lv.items[0].id;
  return null;
}

/**
 * A replacement focus when the focused card left the board (closed out of the
 * window, hidden, deleted): the card now at its old position in the same lane,
 * else the lane's last card, else the first card anywhere.
 */
export function refocusAfter(view: BoardView, was: [number, number] | null): string | null {
  if (was) {
    const items = view.lanes[was[0]]?.items ?? [];
    const pick = items[Math.min(was[1], items.length - 1)];
    if (pick) return pick.id;
  }
  return firstCard(view);
}
