/**
 * The epic tree in the Big Picture: buckets, their epics and sub-epics, and one
 * "No epic" row per bucket, each epic with a roll-up of its work. Pure; the
 * component (EpicTree.svelte) only renders and handles keys.
 *
 * Roll-ups count every non-epic descendant, through sub-epics too. The "No epic"
 * row counts open work only: non-epic beads that are not closed and have no shown
 * epic above them (work under a closed epic counts there while closed epics are
 * hidden).
 */
import { bucketsOf, descendantIds, type GraphIndex } from "../../shared/graph.ts";
import type { Bead, Config } from "../../shared/types.ts";
import { nearestAncestorWhere } from "./ancestry.ts";
import { bucketName } from "./bead-info.ts";
import { blockersOf, isDeferred, isEpic } from "./board.ts";
import { isFolded, type FoldOverrides } from "./folds.ts";
import type { FocusRule } from "./roving-focus.ts";

/** The progress bar's segments, in drawing order. */
export const SEGMENTS = ["closed", "review", "progress", "open", "deferred"] as const;
export type Segment = (typeof SEGMENTS)[number];

/** How each segment reads in a sentence ("3 in review"). */
export const SEGMENT_WORDS: Record<Segment, string> = {
  closed: "done",
  review: "in review",
  progress: "in progress",
  open: "open",
  deferred: "deferred",
};

/** The segment a bead counts towards. Blocked and custom statuses count as open. */
export function segmentOf(b: Pick<Bead, "status" | "defer_until">, now: number): Segment {
  if (b.status === "closed") return "closed";
  if (isDeferred(b, now)) return "deferred";
  if (b.status === "in_progress") return "progress";
  if (b.status === "review") return "review";
  return "open";
}

/** What `bd ready` lists: status open, not deferred, nothing open blocking it. Epics never are. */
export function isReady(b: Bead, byId: ReadonlyMap<string, Bead>, now: number): boolean {
  return !isEpic(b) && b.status === "open" && !isDeferred(b, now) && !blockersOf(b, byId).blocked;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `bd ready` order: priority, then oldest first; the id breaks ties. */
export function readyOrder(a: Bead, b: Bead): number {
  return a.priority - b.priority || cmp(a.created_at, b.created_at) || cmp(a.id, b.id);
}

export interface Rollup {
  counts: Record<Segment, number>;
  total: number;
  /** Closed beads. */
  done: number;
  /** Not closed, and blocked by status or by an open "blocks" dependency. */
  blocked: number;
  /** How many are ready (see isReady). */
  ready: number;
  /** The top of the ready list, or null. */
  next: Bead | null;
}

/** Roll up a set of non-epic beads. Epics passed in are skipped. */
export function rollup(beads: Iterable<Bead>, byId: ReadonlyMap<string, Bead>, now: number): Rollup {
  const counts: Record<Segment, number> = { closed: 0, review: 0, progress: 0, open: 0, deferred: 0 };
  let total = 0;
  let blocked = 0;
  let ready = 0;
  let next: Bead | null = null;
  for (const b of beads) {
    if (isEpic(b)) continue;
    total++;
    counts[segmentOf(b, now)]++;
    if (blockersOf(b, byId).blocked) blocked++;
    if (isReady(b, byId, now)) {
      ready++;
      if (next === null || readyOrder(b, next) < 0) next = b;
    }
  }
  return { counts, total, done: counts.closed, blocked, ready, next };
}

/** The roll-up as sentences, for a tooltip: "3 of 10 done", then the rest of the breakdown. */
export function rollupLines(r: Rollup, opts: { openOnly?: boolean } = {}): string[] {
  if (r.total === 0) return [opts.openOnly ? "No open work" : "No work yet"];
  const rest = SEGMENTS.filter((s) => s !== "closed" && r.counts[s] > 0).map(
    (s) => `${r.counts[s]} ${SEGMENT_WORDS[s]}`,
  );
  const lines = opts.openOnly
    ? [`${r.total} open bead${r.total === 1 ? "" : "s"}${rest.length > 1 ? `: ${rest.join(", ")}` : ""}`]
    : [`${r.done} of ${r.total} done${rest.length > 0 ? `; ${rest.join(", ")}` : ""}`];
  const flags = [r.blocked > 0 ? `${r.blocked} blocked` : "", r.ready > 0 ? `${r.ready} ready` : ""].filter(Boolean);
  if (flags.length > 0) lines.push(flags.join(", "));
  return lines;
}

interface RowBase {
  /** Stable key: the epic id, or "bucket:<label>" / "loose:<label>". Fold overrides use it. */
  key: string;
  depth: number;
  /** The key of the row this one sits under, or null for a bucket. */
  parent: string | null;
  /** Has rows under it, so it can fold. */
  foldable: boolean;
  folded: boolean;
}

export type TreeRow =
  | (RowBase & { kind: "bucket"; label: string | null; name: string; epics: number })
  | (RowBase & { kind: "epic"; bead: Bead; rollup: Rollup })
  | (RowBase & { kind: "loose"; label: string | null; rollup: Rollup });

export interface EpicTreeView {
  /** Every row in tree order, folded ones' descendants included. */
  rows: TreeRow[];
  /** The rows shown: those not under a folded row. */
  visible: TreeRow[];
  byKey: Map<string, TreeRow>;
  /** Closed epics left out because showClosed is off. */
  hiddenClosed: number;
}

export interface TreeOptions {
  now: number;
  showClosed: boolean;
  folds: FoldOverrides;
}

export const bucketKey = (label: string | null): string => `bucket:${label ?? ""}`;
export const looseKey = (label: string | null): string => `loose:${label ?? ""}`;

/** The first bucket label on the bead or, failing that, on its nearest ancestor that has one. */
export function bucketOf(b: Bead, byId: ReadonlyMap<string, Bead>, buckets: Config["buckets"]): string | null {
  const seen = new Set<string>();
  for (let x: Bead | undefined = b; x && !seen.has(x.id); x = x.parent === null ? undefined : byId.get(x.parent)) {
    seen.add(x.id);
    const label = bucketsOf(x, buckets)[0];
    if (label !== undefined) return label;
  }
  return null;
}

/** The nearest ancestor of `b` in `shown`, or null. Guards against cycles. */
function shownAncestor(b: Bead, byId: ReadonlyMap<string, Bead>, shown: ReadonlySet<string>): string | null {
  return nearestAncestorWhere(b, byId, (id) => shown.has(id));
}

/** Open epics first, then by priority and age. */
function epicOrder(a: Bead, b: Bead): number {
  return Number(a.status === "closed") - Number(b.status === "closed") || readyOrder(a, b);
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function buildEpicTree(
  index: Pick<GraphIndex, "byId" | "children">,
  config: Pick<Config, "buckets">,
  opts: TreeOptions,
): EpicTreeView {
  const { byId, children } = index;
  const epics = [...byId.values()].filter(isEpic);
  const shown = new Set(epics.filter((e) => opts.showClosed || e.status !== "closed").map((e) => e.id));

  const subEpics = new Map<string, Bead[]>();
  const topEpics = new Map<string | null, Bead[]>();
  for (const e of epics) {
    if (!shown.has(e.id)) continue;
    const above = shownAncestor(e, byId, shown);
    if (above !== null) push(subEpics, above, e);
    else push(topEpics, bucketOf(e, byId, config.buckets), e);
  }
  // Loose work: open beads with no shown epic above them, so work under a hidden closed epic still counts.
  const loose = new Map<string | null, Bead[]>();
  for (const b of byId.values()) {
    if (isEpic(b) || b.status === "closed" || shownAncestor(b, byId, shown) !== null) continue;
    push(loose, bucketOf(b, byId, config.buckets), b);
  }

  const name = (label: string | null): string => (label === null ? "No bucket" : bucketName(label, config));
  const buckets = [...new Set([...topEpics.keys(), ...loose.keys()])].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : name(a).localeCompare(name(b)) || cmp(a, b),
  );

  const rows: TreeRow[] = [];
  const folded = (key: string, foldable: boolean): boolean => foldable && isFolded(opts.folds, key);
  const countEpics = (list: readonly Bead[]): number =>
    list.reduce((n, e) => n + 1 + countEpics(subEpics.get(e.id) ?? []), 0);

  const addEpic = (e: Bead, depth: number, parent: string): void => {
    const kids = (subEpics.get(e.id) ?? []).sort(epicOrder);
    const below = descendantIds(e.id, children).flatMap((id) => byId.get(id) ?? []);
    const foldable = kids.length > 0;
    rows.push({
      kind: "epic",
      key: e.id,
      depth,
      parent,
      foldable,
      folded: folded(e.id, foldable),
      bead: e,
      rollup: rollup(below, byId, opts.now),
    });
    for (const k of kids) addEpic(k, depth + 1, e.id);
  };

  for (const label of buckets) {
    const key = bucketKey(label);
    const tops = (topEpics.get(label) ?? []).sort(epicOrder);
    rows.push({
      kind: "bucket",
      key,
      depth: 0,
      parent: null,
      foldable: true,
      folded: folded(key, true),
      label,
      name: name(label),
      epics: countEpics(tops),
    });
    for (const e of tops) addEpic(e, 1, key);
    const work = loose.get(label);
    if (work) {
      rows.push({
        kind: "loose",
        key: looseKey(label),
        depth: 1,
        parent: key,
        foldable: false,
        folded: false,
        label,
        rollup: rollup(work, byId, opts.now),
      });
    }
  }

  const visible: TreeRow[] = [];
  let cut = Infinity;
  for (const r of rows) {
    if (r.depth > cut) continue;
    cut = r.folded ? r.depth : Infinity;
    visible.push(r);
  }
  return { rows, visible, byKey: new Map(rows.map((r) => [r.key, r])), hiddenClosed: epics.length - shown.size };
}

// ---- Navigation and folding, by row key ----

export type TreeMove = "down" | "up" | "first" | "last";

/** The visible row to focus after a move; null when there are no rows. An unknown key starts from the top. */
export function moveInTree(view: EpicTreeView, key: string | null, dir: TreeMove): string | null {
  const v = view.visible;
  if (v.length === 0) return null;
  const i = key === null ? -1 : v.findIndex((r) => r.key === key);
  const at =
    dir === "first" || i < 0
      ? 0
      : dir === "last"
        ? v.length - 1
        : Math.max(0, Math.min(v.length - 1, i + (dir === "down" ? 1 : -1)));
  return v[at]?.key ?? null;
}

/**
 * The next shown epic row after `key` (dir 1) or before it (dir -1), skipping bucket and "No epic"
 * rows: where j/k go while the bead modal is open from the tree. Null when there is none that way.
 */
export function stepEpic(view: EpicTreeView, key: string | null, dir: 1 | -1): string | null {
  const v = view.visible;
  const at = key === null ? -1 : v.findIndex((r) => r.key === key);
  const start = at < 0 ? (dir === 1 ? 0 : v.length - 1) : at + dir;
  for (let i = start; i >= 0 && i < v.length; i += dir) {
    const row = v[i];
    if (row?.kind === "epic") return row.key;
  }
  return null;
}

/** The row itself if it is shown, else its nearest shown ancestor, else the first row (e.g. after a refresh dropped it). */
export function visibleRow(view: EpicTreeView, key: string | null): string | null {
  const shown = new Set(view.visible.map((r) => r.key));
  for (let k = key; k !== null;) {
    if (shown.has(k)) return k;
    k = view.byKey.get(k)?.parent ?? null;
  }
  return view.visible[0]?.key ?? null;
}

/** How the tree keeps its focus on a shown row (lib/roving-focus.ts): a hidden one hands it on as visibleRow does. */
export function treeFocusRule(view: EpicTreeView): FocusRule {
  const shown = new Set(view.visible.map((r) => r.key));
  return {
    locate: (key) => (shown.has(key) ? true : null),
    fallback: (key) => visibleRow(view, key),
  };
}

/** The row a fold key acts on: the row when it can fold, else the row holding it. */
export function foldTarget(view: EpicTreeView, key: string | null): TreeRow | null {
  const row = key === null ? undefined : view.byKey.get(key);
  if (!row) return null;
  if (row.foldable) return row;
  return row.parent === null ? null : (view.byKey.get(row.parent) ?? null);
}

/** The first row under `key`, when it is shown. */
export function firstChild(view: EpicTreeView, key: string): string | null {
  const i = view.visible.findIndex((r) => r.key === key);
  const next = view.visible[i + 1];
  return i >= 0 && next?.parent === key ? next.key : null;
}

/** Every row that can fold. */
export function foldableKeys(view: EpicTreeView): string[] {
  return view.rows.filter((r) => r.foldable).map((r) => r.key);
}
