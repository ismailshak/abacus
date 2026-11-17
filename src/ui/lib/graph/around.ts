/**
 * The graph around one bead (bead scope), placed by hand rather than by ELK so it
 * reads from the bead outwards (w-l71.10):
 *
 *                 grandparent, blockers' blockers                band -2
 *          blockers ...    parent    ... blockers                band -1
 *    discovered-from     [ the bead ]     related                band  0
 *         children (a fan when many) ... dependents              band +1
 *               grandchildren, dependents' dependents            band +2
 *
 * A bead's band is the band of the bead it was reached through, plus a step: up for a
 * parent or a blocker, down for a child or a dependent, level for a soft link
 * (related, discovered-from, supersedes). Level beads stand in columns beside the
 * centre: where a bead came from (discovered-from, supersedes) on the left, related on
 * the right. Each row is centred on the bead, with its parent and children in the middle
 * so tree lines drop straight; the rest split either side. Only the parent/children slice
 * uses the epic tree's machinery (buses, and a fan for many leaf children); everything
 * else is a link curve from layout.ts.
 *
 * Also here: the role of each direct neighbour, for the node labels and the header
 * counts (what hold-r's peek showed).
 */
import {
  blockersFirst,
  FAN_MIN,
  fanCells,
  LAYER_GAP,
  linkPaths,
  makeFan,
  NODE_GAP,
  NODE_H,
  NODE_W,
  orderedChildren,
  treeLines,
  type ElkLike,
  type Fan,
  type GraphLayout,
  layoutGraph,
  type Rect,
} from "./layout.ts";
import { compareIds, type GraphModel } from "./model.ts";

/** How a bead relates to the one it was reached through. */
export type Role = "parent" | "child" | "blocker" | "blocked" | "related";
/** The roles a label or a count is about: links, not the tree (tree lines show that). */
export type LinkRole = "blocker" | "blocked" | "related";

/** At most this many beads in a row above or below. */
export const BAND_COLS = 6;
/** At most this many beads in a column beside the centre. */
export const SIDE_ROWS = 4;
/** Between the centre and its first side column, room for the link curves. */
export const SIDE_GAP = 64;
/** Between side columns. */
export const COL_GAP = 40;
const PADDING = 32;

const STEP: Record<Role, number> = { parent: -1, blocker: -1, child: 1, blocked: 1, related: 0 };
/** Placement: the tree wins (so tree lines run down), then blocks, then soft links. */
const PLACE_ORDER: readonly Role[] = ["parent", "child", "blocker", "blocked", "related"];
/** Labels and counts, strongest first, as the peek had them. */
const LINK_ORDER: readonly LinkRole[] = ["blocker", "blocked", "related"];

const LABELS: Record<LinkRole, readonly [open: string, closed: string]> = {
  blocker: ["Blocks this", "Was blocking"],
  blocked: ["Waiting on this", "Was waiting"],
  related: ["Related", "Related"],
};

/** The tag on a neighbour of the centre; a closed blocker "was blocking". */
export function roleLabel(role: LinkRole, closed: boolean): string {
  return LABELS[role][closed ? 1 : 0];
}

interface Ties {
  roles: Set<Role>;
  /** A soft link that says where one came from: discovered-from or supersedes. */
  provenance: boolean;
}

/** For every bead, how each bead it touches relates to it. */
function tiesOf(model: GraphModel): Map<string, Map<string, Ties>> {
  const out = new Map<string, Map<string, Ties>>();
  const add = (at: string, other: string, role: Role, provenance = false) => {
    if (at === other) return;
    const m = out.get(at) ?? new Map<string, Ties>();
    out.set(at, m);
    const t = m.get(other) ?? { roles: new Set<Role>(), provenance: false };
    m.set(other, t);
    t.roles.add(role);
    t.provenance ||= provenance;
  };
  for (const e of model.edges) {
    if (e.kind === "child") {
      add(e.to, e.from, "parent");
      add(e.from, e.to, "child");
    } else if (e.kind === "blocks") {
      add(e.to, e.from, "blocker");
      add(e.from, e.to, "blocked");
    } else {
      const prov = e.kind !== "related";
      // The bead that was discovered from (or supersedes) another sees it as its source.
      add(e.from, e.to, "related", prov);
      add(e.to, e.from, "related");
    }
  }
  return out;
}

/** The link role of each bead linked to the centre (blocker, then blocked, then related). */
export function aroundRoles(model: GraphModel): Map<string, LinkRole> {
  const out = new Map<string, LinkRole>();
  for (const [id, t] of tiesOf(model).get(model.root) ?? []) {
    const role = LINK_ORDER.find((r) => t.roles.has(r));
    if (role) out.set(id, role);
  }
  return out;
}

export interface AroundCounts {
  /** Beads the centre waits on. */
  blockers: number;
  /** Beads waiting on the centre. */
  blocked: number;
  related: number;
}

export function aroundCounts(model: GraphModel): AroundCounts {
  const c: AroundCounts = { blockers: 0, blocked: 0, related: 0 };
  for (const role of aroundRoles(model).values()) {
    if (role === "blocker") c.blockers++;
    else if (role === "blocked") c.blocked++;
    else c.related++;
  }
  return c;
}

export type Side = "left" | "right";

export interface Placement {
  band: number;
  /** The bead it was reached through (null for the centre). */
  via: string | null;
  /** How it relates to `via`. */
  role: Role | null;
  /** Band 0 only: which side of the centre. Null when it depends on where `via` lands. */
  side: Side | null;
}

/**
 * Band of every bead: breadth first from the centre, in the model's order (distance,
 * then id), each bead placed from the first bead that reaches it.
 */
export function aroundBands(model: GraphModel): Map<string, Placement> {
  const ties = tiesOf(model);
  const out = new Map<string, Placement>([[model.root, { band: 0, via: null, role: null, side: null }]]);
  const queue = [model.root];
  while (queue.length > 0) {
    const at = queue.shift()!;
    const from = out.get(at)!;
    const near = ties.get(at);
    if (!near) continue;
    for (const n of model.nodes) {
      const t = near.get(n.id);
      if (!t || out.has(n.id)) continue;
      const role = PLACE_ORDER.find((r) => t.roles.has(r))!;
      const band = Math.max(-2, Math.min(2, from.band + STEP[role]));
      let side: Side | null = null;
      if (band === 0) {
        if (at === model.root) side = t.provenance ? "left" : "right";
        else if (from.band === 0) side = from.side;
      }
      out.set(n.id, { band, via: at, role, side });
      queue.push(n.id);
    }
  }
  for (const n of model.nodes) if (!out.has(n.id)) out.set(n.id, { band: 2, via: null, role: null, side: null });
  return out;
}

// ---------------------------------------------------------------- rows

interface Item {
  /** A bead id, or a fan's id. */
  id: string;
  w: number;
  h: number;
}

const ROW_CAP = BAND_COLS * NODE_W + (BAND_COLS - 1) * NODE_GAP;
const widthOf = (items: readonly Item[]) =>
  items.reduce((s, it) => s + it.w, 0) + Math.max(0, items.length - 1) * NODE_GAP;

/**
 * Rows of a band, nearest the centre first, as left edges relative to the centre's
 * middle. The first row puts `core` (parent, children) in the middle with the inner
 * ends of `left` and `right` beside it while they fit; what is left wraps into further
 * rows, each centred.
 */
export function bandRows(core: Item[], left: Item[], right: Item[]): { item: Item; x: number }[][] {
  const L: Item[] = [];
  const R: Item[] = [];
  let w = widthOf(core);
  let li = left.length - 1;
  let ri = 0;
  while (li >= 0 || ri < right.length) {
    const takeRight = ri < right.length && (li < 0 || R.length <= L.length);
    const it = takeRight ? right[ri]! : left[li]!;
    const next = w + (w > 0 ? NODE_GAP : 0) + it.w;
    if (next > ROW_CAP && w > 0) break;
    w = next;
    if (takeRight) {
      R.push(it);
      ri++;
    } else {
      L.unshift(it);
      li--;
    }
  }
  const rows: { item: Item; x: number }[][] = [];
  const lay = (items: Item[], x0: number) => {
    let x = x0;
    return items.map((item) => {
      const at = { item, x };
      x += item.w + NODE_GAP;
      return at;
    });
  };
  if (core.length > 0) {
    const c0 = -widthOf(core) / 2;
    const lw = widthOf(L);
    rows.push(lay([...L, ...core, ...R], c0 - lw - (L.length > 0 ? NODE_GAP : 0)));
  } else if (L.length + R.length > 0) {
    const all = [...L, ...R];
    rows.push(lay(all, -widthOf(all) / 2));
  }
  const rest = [...left.slice(0, li + 1), ...right.slice(ri)];
  let row: Item[] = [];
  const flush = () => {
    if (row.length > 0) rows.push(lay(row, -widthOf(row) / 2));
    row = [];
  };
  for (const it of rest) {
    if (row.length > 0 && widthOf([...row, it]) > ROW_CAP) flush();
    row.push(it);
  }
  flush();
  return rows;
}

/** Columns of beads beside the centre, nearest first, each centred on the centre's middle. */
function sideColumns(ids: string[], side: Side): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (let c = 0; c * SIDE_ROWS < ids.length; c++) {
    const col = ids.slice(c * SIDE_ROWS, (c + 1) * SIDE_ROWS);
    const h = col.length * NODE_H + (col.length - 1) * NODE_GAP;
    const x =
      side === "right"
        ? NODE_W / 2 + SIDE_GAP + c * (NODE_W + COL_GAP)
        : -NODE_W / 2 - SIDE_GAP - NODE_W - c * (NODE_W + COL_GAP);
    col.forEach((id, i) => out.set(id, { x, y: NODE_H / 2 - h / 2 + i * (NODE_H + NODE_GAP), w: NODE_W, h: NODE_H }));
  }
  return out;
}

/** First half to the left, the rest to the right, so a row still reads in order. */
function halves<T>(list: T[]): [T[], T[]] {
  const k = Math.floor(list.length / 2);
  return [list.slice(0, k), list.slice(k)];
}

// ---------------------------------------------------------------- layout

/** Lay out a bead-scope model; an epic still goes to ELK (layout.ts). */
export function layoutFor(model: GraphModel, elk: ElkLike): Promise<GraphLayout> {
  return model.scope.kind === "bead" ? Promise.resolve(layoutAround(model)) : layoutGraph(model, elk);
}

/** A bead or a fan in a band, and the bead it hangs off. */
interface Entry {
  id: string;
  via: string | null;
  core: boolean;
}

export function layoutAround(model: GraphModel): GraphLayout {
  const place = aroundBands(model);
  const root = model.root;
  const kids = orderedChildren(model);
  const blocks = model.edges.filter((e) => e.kind === "blocks");

  // Fans: many leaf children hanging straight down from their parent, as in the epic tree.
  const fans: Fan[] = [];
  const box = new Map<string, string>();
  for (const [parent, list] of kids) {
    const p = place.get(parent)!;
    const leaves = list.filter((id) => {
      const q = place.get(id)!;
      return !kids.has(id) && q.via === parent && q.role === "child" && q.band === p.band + 1 && q.band !== 0;
    });
    if (leaves.length < FAN_MIN) continue;
    const fan = makeFan(parent, leaves, blocks);
    fans.push(fan);
    for (const m of leaves) box.set(m, fan.id);
  }
  const fanById = new Map(fans.map((f) => [f.id, f]));
  const itemOf = (id: string): Item => {
    const f = fanById.get(id);
    return f ? { id, w: f.w, h: f.h } : { id, w: NODE_W, h: NODE_H };
  };

  /** What goes in a band: beads (not fan members) and fans; the centre's parent and children are its core. */
  const entries = (band: number): Entry[] => {
    const out: Entry[] = [];
    for (const n of model.nodes) {
      const p = place.get(n.id)!;
      if (n.id === root || p.band !== band || box.has(n.id)) continue;
      out.push({ id: n.id, via: p.via, core: p.via === root && (p.role === "parent" || p.role === "child") });
    }
    for (const f of fans) {
      if (place.get(f.parent)!.band + 1 === band) out.push({ id: f.id, via: f.parent, core: f.parent === root });
    }
    return out;
  };

  // Band 0: the centre at the origin (x is relative to its middle), level neighbours in columns.
  const at = new Map<string, Rect>([[root, { x: -NODE_W / 2, y: 0, w: NODE_W, h: NODE_H }]]);
  const level = model.nodes.filter((n) => n.id !== root && place.get(n.id)!.band === 0).map((n) => n.id);
  const firstHop = (s: Side) => level.filter((id) => place.get(id)!.via === root && place.get(id)!.side === s);
  const left = firstHop("left");
  const right = firstHop("right");
  // Keep the sides even when one would need a second column and the other has room.
  while (right.length > SIDE_ROWS && left.length + 1 < right.length) left.push(right.pop()!);
  while (left.length > SIDE_ROWS && right.length + 1 < left.length) right.push(left.pop()!);
  for (const id of left) place.get(id)!.side = "left";
  for (const id of right) place.get(id)!.side = "right";
  const placeColumns = () => {
    for (const [id, r] of sideColumns(left, "left")) at.set(id, r);
    for (const [id, r] of sideColumns(right, "right")) at.set(id, r);
  };
  placeColumns();

  /** Band ±1 as rows: the core in the middle, the centre's other neighbours either side, then the rest by where their way in is. */
  const nearRows = (band: number, mid: (via: string | null) => number) => {
    const list = entries(band);
    const core = list.filter((e) => e.core).map((e) => itemOf(e.id));
    const own = blockersFirst(
      list.filter((e) => !e.core && e.via === root).map((e) => e.id),
      blocks,
    );
    const [l, r] = halves(own.map(itemOf));
    const extras = list
      .filter((e) => e.via !== root)
      .map((e) => ({ id: e.id, x: mid(e.via) }))
      .sort((a, b) => a.x - b.x || compareIds(a.id, b.id));
    const xl = extras.filter((e) => e.x < 0).map((e) => itemOf(e.id));
    const xr = extras.filter((e) => e.x >= 0).map((e) => itemOf(e.id));
    return bandRows(core, [...xl, ...l], [...r, ...xr]);
  };

  // A first pass of band ±1 (second-hop beads all on the right) tells later ones which side to take.
  const firstMid = new Map<string, number>();
  for (const band of [-1, 1]) {
    for (const row of nearRows(band, () => 0)) for (const { item, x } of row) firstMid.set(item.id, x + item.w / 2);
  }
  /** Middle of the bead (or its fan) that `via` names: placed if it is, else from the first pass. */
  const viaMid = (via: string | null): number => {
    if (via === null) return 0;
    const r = at.get(via) ?? at.get(box.get(via) ?? "");
    if (r) return r.x + r.w / 2;
    return firstMid.get(box.get(via) ?? via) ?? 0;
  };

  // Second-hop beads level with the centre go beside it, on their way in's side.
  for (const id of level) {
    const p = place.get(id)!;
    if (p.via === root) continue;
    p.side ??= viaMid(p.via) < 0 ? "left" : "right";
    (p.side === "left" ? left : right).push(id);
  }
  placeColumns();

  let top = Math.min(...[...at.values()].map((r) => r.y));
  let bottom = Math.max(...[...at.values()].map((r) => r.y + r.h));
  /** Stack rows above (dir -1) or below (dir 1) what is placed so far. */
  const stack = (rows: { item: Item; x: number }[][], dir: -1 | 1) => {
    for (const row of rows) {
      const h = Math.max(...row.map((p) => p.item.h));
      const y = dir < 0 ? top - LAYER_GAP - h : bottom + LAYER_GAP;
      for (const { item, x } of row) at.set(item.id, { x, y: dir < 0 ? y + h - item.h : y, w: item.w, h: item.h });
      if (dir < 0) top = y;
      else bottom = y + h;
    }
  };
  for (const dir of [-1, 1] as const) {
    stack(nearRows(dir, viaMid), dir);
    const far = entries(2 * dir)
      .map((e) => ({ id: e.id, x: viaMid(e.via) }))
      .sort((a, b) => a.x - b.x || compareIds(a.id, b.id));
    stack(
      bandRows(
        [],
        far.filter((e) => e.x < 0).map((e) => itemOf(e.id)),
        far.filter((e) => e.x >= 0).map((e) => itemOf(e.id)),
      ),
      dir,
    );
  }

  // Into positive space, with padding.
  const boxes = [...at.values()];
  const dx = PADDING - Math.min(...boxes.map((r) => r.x));
  const dy = PADDING - Math.min(...boxes.map((r) => r.y));
  const placed = new Map<string, Rect>();
  for (const [id, r] of at) placed.set(id, { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });
  const nodes = new Map<string, Rect>();
  for (const n of model.nodes) {
    const r = placed.get(n.id);
    if (r) nodes.set(n.id, r);
  }
  for (const f of fans) {
    const fr = placed.get(f.id);
    if (!fr) continue;
    for (const [id, p] of fanCells(f)) nodes.set(id, { x: fr.x + p.x, y: fr.y + p.y, w: NODE_W, h: NODE_H });
  }

  let width = 0;
  let height = 0;
  for (const r of placed.values()) {
    width = Math.max(width, r.x + r.w + PADDING);
    height = Math.max(height, r.y + r.h + PADDING);
  }
  const prep = { kids, box, fans };
  const levelIds = new Set([root, ...level]);
  return {
    nodes,
    tree: treeLines(prep, placed, nodes),
    links: linkPaths(model, prep, placed, nodes, (a, b) => levelIds.has(a) && levelIds.has(b)),
    width,
    height,
    elkMs: 0,
  };
}
