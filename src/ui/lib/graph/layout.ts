/**
 * Graph model to positions. ELK (layered, top-down) places the nodes; the rest
 * is ours and pure, so it is unit-tested without ELK:
 *
 *   fans     A parent with many leaf children would make one very wide row.
 *            Those leaves are laid out by ELK as one "fan" block, which we then
 *            fill as a grid of rows. The trunk runs down a gap in the middle,
 *            each row hangs off its own bus, and each child keeps its own drop
 *            line, so no box is drawn around them (decision 11).
 *   nudge    NETWORK_SIMPLEX still leans the root to one side; the root is
 *            moved over the middle of its children afterwards (decision 10).
 *   lines    Tree lines are drawn as buses (parent, bus, a drop per child);
 *            links (blocks, related, ...) are curves drawn on top, with their
 *            end points spread along each node's edge.
 *
 * ELK runs off the main thread (elk.ts); this file only builds its input and
 * reads its output.
 */
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import { compareIds, type GraphEdge, type GraphModel } from "./model.ts";

export const NODE_W = 220;
export const NODE_H = 52;
/** Room between layers for the bus and for curves to turn. */
export const LAYER_GAP = 64;
export const NODE_GAP = 20;
/** A parent with at least this many leaf children gets a fan (see above). */
export const FAN_MIN = 7;
export const FAN_GAP_X = 16;
/** The middle column gap, wide enough for the trunk to read as a line of its own. */
export const FAN_MID_GAP = 40;
/** Vertical gap above each fan row; its bus runs through the middle of it. */
export const FAN_ROW_GAP = 32;
const PADDING = 32;

/** ELK options; see the report in w-l71.9 for why these. */
export const ELK_OPTIONS: Record<string, string> = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
  "elk.layered.spacing.nodeNodeBetweenLayers": String(LAYER_GAP),
  "elk.spacing.nodeNode": String(NODE_GAP),
  "elk.spacing.componentComponent": "48",
  "elk.separateConnectedComponents": "true",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.padding": `[top=${PADDING},left=${PADDING},bottom=${PADDING},right=${PADDING}]`,
};

export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LinkPath {
  edge: GraphEdge;
  d: string;
}

export interface GraphLayout {
  /** Top-left corner and size of every node, by id. */
  nodes: Map<string, Rect>;
  /** One SVG path per parent: trunk, buses and a drop per child. */
  tree: { parent: string; d: string }[];
  links: LinkPath[];
  width: number;
  height: number;
  /** Milliseconds spent in ELK, for the report and the dev console. */
  elkMs: number;
}

// ---------------------------------------------------------------- ordering

/**
 * Children of every node in display order: blockers before what they block,
 * then natural id order. ELK keeps this order (considerModelOrder).
 */
export function orderedChildren(model: GraphModel): Map<string, string[]> {
  const kids = new Map<string, string[]>();
  for (const n of model.nodes) {
    if (!n.parent) continue;
    const list = kids.get(n.parent) ?? [];
    list.push(n.id);
    kids.set(n.parent, list);
  }
  const blocks = model.edges.filter((e) => e.kind === "blocks");
  for (const [parent, list] of kids) kids.set(parent, blockersFirst(list, blocks));
  return kids;
}

/** Kahn's algorithm over the blocks edges among `ids`, ties (and cycles) by id. */
export function blockersFirst(ids: readonly string[], blocks: readonly GraphEdge[]): string[] {
  const set = new Set(ids);
  const indeg = new Map(ids.map((id) => [id, 0]));
  const out = new Map<string, string[]>();
  for (const e of blocks) {
    if (!set.has(e.from) || !set.has(e.to) || e.from === e.to) continue;
    indeg.set(e.to, indeg.get(e.to)! + 1);
    out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  }
  const done = new Set<string>();
  const result: string[] = [];
  const pending = [...ids].sort(compareIds);
  while (result.length < ids.length) {
    const next = pending.find((id) => !done.has(id) && indeg.get(id) === 0) ?? pending.find((id) => !done.has(id))!;
    done.add(next);
    result.push(next);
    for (const to of out.get(next) ?? []) indeg.set(to, indeg.get(to)! - 1);
  }
  return result;
}

// ---------------------------------------------------------------- fans

export interface Fan {
  id: string;
  parent: string;
  /** Leaves by row, top to bottom. */
  rows: string[][];
  cols: number;
  w: number;
  h: number;
}

/** Even column count (so the trunk has a middle gap), about square in nodes, 4 to 8 wide. */
export function fanColumns(n: number): number {
  const c = Math.ceil(Math.sqrt(n));
  return Math.min(8, Math.max(4, c + (c % 2)));
}

/**
 * Blocks depth among the members (0: nothing among them blocks it), so blocks
 * arrows inside a fan run down from row to row. Members caught in a cycle go
 * one level below the rest.
 */
export function blocksLevels(members: readonly string[], blocks: readonly GraphEdge[]): string[][] {
  const set = new Set(members);
  const inner = blocks.filter((e) => set.has(e.from) && set.has(e.to) && e.from !== e.to);
  const level = new Map<string, number>();
  const pending = new Set(members);
  for (let depth = 0; pending.size > 0; depth++) {
    const ready = [...pending].filter((id) => inner.every((e) => e.to !== id || !pending.has(e.from)));
    const take = ready.length > 0 ? ready : [...pending];
    for (const id of take) {
      level.set(id, depth);
      pending.delete(id);
    }
  }
  const out: string[][] = [];
  for (const id of members) (out[level.get(id)!] ??= []).push(id);
  return out.filter((row) => row !== undefined);
}

export function makeFan(parent: string, members: string[], blocks: readonly GraphEdge[] = []): Fan {
  const cols = fanColumns(members.length);
  const rows: string[][] = [];
  for (const level of blocksLevels(members, blocks)) {
    for (let i = 0; i < level.length; i += cols) rows.push(level.slice(i, i + cols));
  }
  return {
    id: `fan:${parent}`,
    parent,
    rows,
    cols,
    w: cols * NODE_W + (cols - 2) * FAN_GAP_X + FAN_MID_GAP,
    h: rows.length * (NODE_H + FAN_ROW_GAP),
  };
}

/**
 * Where each member of a fan goes, relative to the fan's top-left. Each row is
 * split either side of the middle gap (the odd one out goes right), so the
 * trunk never runs behind a node.
 */
export function fanCells(fan: Fan): Map<string, Point> {
  const out = new Map<string, Point>();
  const mid = fan.w / 2;
  fan.rows.forEach((row, r) => {
    const y = r * (NODE_H + FAN_ROW_GAP) + FAN_ROW_GAP;
    const left = Math.floor(row.length / 2);
    row.forEach((id, i) => {
      const x =
        i < left
          ? mid - FAN_MID_GAP / 2 - (left - i) * (NODE_W + FAN_GAP_X) + FAN_GAP_X
          : mid + FAN_MID_GAP / 2 + (i - left) * (NODE_W + FAN_GAP_X);
      out.set(id, { x, y });
    });
  });
  return out;
}

/** Leaves (no children in the graph) of each parent with at least FAN_MIN of them. */
export function findFans(model: GraphModel, kids: Map<string, string[]>): Fan[] {
  const blocks = model.edges.filter((e) => e.kind === "blocks");
  const fans: Fan[] = [];
  for (const [parent, list] of kids) {
    const leaves = list.filter((id) => !kids.has(id));
    if (leaves.length >= FAN_MIN) fans.push(makeFan(parent, leaves, blocks));
  }
  return fans;
}

// ---------------------------------------------------------------- ELK input

export interface Prepared {
  elk: ElkNode;
  fans: Fan[];
  /** Graph node id -> ELK node id (a fan's id for its members). */
  box: Map<string, string>;
  kids: Map<string, string[]>;
}

export function prepareLayout(model: GraphModel): Prepared {
  const kids = orderedChildren(model);
  const fans = findFans(model, kids);
  const box = new Map<string, string>();
  for (const f of fans) for (const m of f.rows.flat()) box.set(m, f.id);
  const elkId = (id: string) => box.get(id) ?? id;

  // Depth first in display order, so siblings and subtrees stay together.
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    const key = elkId(id);
    if (!seen.has(key)) {
      seen.add(key);
      order.push(key);
    }
    for (const c of kids.get(id) ?? []) visit(c);
  };
  visit(model.root);
  for (const n of model.nodes) if (!n.parent) visit(n.id);

  const fanById = new Map(fans.map((f) => [f.id, f]));
  const children: ElkNode[] = order.map((id) => {
    const fan = fanById.get(id);
    if (!fan) return { id, width: NODE_W, height: NODE_H };
    return {
      id,
      width: fan.w,
      height: fan.h,
      // A port at the top middle, so the parent lines up over the trunk.
      ports: [{ id: `${id}:in`, x: fan.w / 2, y: 0, width: 0, height: 0, layoutOptions: { "elk.port.side": "NORTH" } }],
      layoutOptions: { "elk.portConstraints": "FIXED_POS" },
    };
  });

  const ghosts = new Set(model.nodes.filter((n) => n.ghost).map((n) => n.id));
  const tree = model.scope.kind === "epic";
  const edges: ElkExtendedEdge[] = [];
  const have = new Set<string>();
  for (const e of model.edges) {
    // The epic graph is laid out as its tree; links only pull ghosts under their neighbour.
    let from = e.from;
    let to = e.to;
    if (tree && e.kind !== "child") {
      if (ghosts.has(from) === ghosts.has(to)) continue;
      if (ghosts.has(from)) [from, to] = [to, from];
    }
    const s = elkId(from);
    const t = elkId(to);
    const key = `${s}>${t}`;
    if (s === t || have.has(key)) continue;
    have.add(key);
    const fan = fanById.get(t);
    edges.push({
      id: `e${edges.length}`,
      sources: [s],
      targets: [fan && e.kind === "child" && fan.parent === from ? `${t}:in` : t],
    });
  }
  return { elk: { id: "root", layoutOptions: ELK_OPTIONS, children, edges }, fans, box, kids };
}

// ---------------------------------------------------------------- ELK output

export function finishLayout(model: GraphModel, prep: Prepared, out: ElkNode, elkMs = 0): GraphLayout {
  const placed = new Map<string, Rect>();
  for (const c of out.children ?? []) placed.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? 0, h: c.height ?? 0 });
  alignRows(placed);

  const nodes = new Map<string, Rect>();
  for (const n of model.nodes) {
    const r = placed.get(n.id);
    if (r) nodes.set(n.id, r);
  }
  for (const fan of prep.fans) {
    const at = placed.get(fan.id);
    if (!at) continue;
    for (const [id, p] of fanCells(fan)) nodes.set(id, { x: at.x + p.x, y: at.y + p.y, w: NODE_W, h: NODE_H });
  }

  centreRoot(model.root, prep, placed, nodes);

  let width = 0;
  let height = 0;
  for (const r of [...nodes.values(), ...placed.values()]) {
    width = Math.max(width, r.x + r.w + PADDING);
    height = Math.max(height, r.y + r.h + PADDING);
  }
  return {
    nodes,
    tree: treeLines(prep, placed, nodes),
    links: linkPaths(model, prep, placed, nodes),
    width,
    height,
    elkMs,
  };
}

/**
 * ELK centres a layer's nodes on each other, so next to a tall fan a node
 * floats halfway down. Top-align each row: boxes whose vertical spans overlap
 * are one layer (layers never overlap, and boxes in a layer never overlap
 * sideways, so moving them up is safe).
 */
export function alignRows(placed: Map<string, Rect>): void {
  const boxes = [...placed.values()].sort((a, b) => a.y - b.y);
  let row: Rect[] = [];
  let bottom = -Infinity;
  const flush = () => {
    const top = Math.min(...row.map((r) => r.y));
    for (const r of row) r.y = top;
  };
  for (const b of boxes) {
    if (row.length > 0 && b.y >= bottom) {
      flush();
      row = [];
      bottom = -Infinity;
    }
    row.push(b);
    bottom = Math.max(bottom, b.y + b.h);
  }
  if (row.length > 0) flush();
}

/**
 * Decision 10: move the root over the middle of its children (fan blocks
 * count as one child), unless that would make it overlap something in its row.
 */
export function centreRoot(
  root: string,
  prep: Pick<Prepared, "kids" | "box">,
  placed: Map<string, Rect>,
  nodes: Map<string, Rect>,
): void {
  const r = nodes.get(root);
  const boxes = [...new Set((prep.kids.get(root) ?? []).map((id) => prep.box.get(id) ?? id))];
  const spans = boxes.map((id) => placed.get(id)).filter((b): b is Rect => b !== undefined);
  if (!r || spans.length === 0) return;
  const left = Math.min(...spans.map((s) => s.x));
  const right = Math.max(...spans.map((s) => s.x + s.w));
  const x = (left + right) / 2 - r.w / 2;
  const moved = { ...r, x };
  for (const [id, o] of placed) {
    if (id === root) continue;
    const sameRow = o.y < moved.y + moved.h && moved.y < o.y + o.h;
    if (sameRow && o.x < moved.x + moved.w && moved.x < o.x + o.w) return;
  }
  nodes.set(root, moved);
  placed.set(root, moved);
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Per parent, the boxes (a node, or a fan for its members) a bus can reach: those in
 * the nearest row below the parent. In an epic that is every child; around a bead,
 * blocks can push children further down, and those are drawn as curves instead, so a
 * drop never runs behind the rows in between.
 */
export function busTargets(
  prep: Pick<Prepared, "kids" | "box" | "fans">,
  placed: Map<string, Rect>,
  nodes: Map<string, Rect>,
): Map<string, { id: string; r: Rect }[]> {
  const fanIds = new Set(prep.fans.map((f) => f.id));
  const out = new Map<string, { id: string; r: Rect }[]>();
  for (const [parent, list] of prep.kids) {
    const p = nodes.get(parent);
    if (!p) continue;
    const below = [...new Set(list.map((id) => prep.box.get(id) ?? id))]
      .map((id) => ({ id, r: fanIds.has(id) ? placed.get(id) : nodes.get(id) }))
      .filter((t): t is { id: string; r: Rect } => t.r !== undefined && t.r.y > p.y + p.h);
    if (below.length === 0) continue;
    const top = Math.min(...below.map((t) => t.r.y));
    out.set(
      parent,
      below.filter((t) => t.r.y < top + 1),
    );
  }
  return out;
}

/** Trunk, bus and drops per parent; a fan adds a trunk through its middle gap and a bus per row. */
export function treeLines(
  prep: Pick<Prepared, "kids" | "box" | "fans">,
  placed: Map<string, Rect>,
  nodes: Map<string, Rect>,
): { parent: string; d: string }[] {
  const out: { parent: string; d: string }[] = [];
  const fanById = new Map(prep.fans.map((f) => [f.id, f]));
  for (const [parent, targets] of busTargets(prep, placed, nodes)) {
    const p = nodes.get(parent)!;
    const px = p.x + p.w / 2;
    const pb = p.y + p.h;
    // In the channel just above the children's row, not just below the parent: a taller
    // neighbour of the parent (a fan) may reach further down than the parent does.
    const busY =
      Math.min(...targets.map((t) => t.r.y)) - Math.min(LAYER_GAP, Math.min(...targets.map((t) => t.r.y - pb))) / 2;
    const xs = targets.map((t) => t.r.x + t.r.w / 2);
    const parts = [`M${round(px)},${round(pb)}V${round(busY)}`];
    const lo = Math.min(px, ...xs);
    const hi = Math.max(px, ...xs);
    if (hi - lo > 0.5) parts.push(`M${round(lo)},${round(busY)}H${round(hi)}`);
    for (const t of targets) {
      const cx = t.r.x + t.r.w / 2;
      parts.push(`M${round(cx)},${round(busY)}V${round(t.r.y)}`);
      const fan = fanById.get(t.id);
      if (fan) parts.push(fanLines(fan, t.r, nodes));
    }
    out.push({ parent, d: parts.join("") });
  }
  return out;
}

function fanLines(fan: Fan, at: Rect, nodes: Map<string, Rect>): string {
  const mid = at.x + at.w / 2;
  const parts: string[] = [];
  let lastBus = at.y;
  for (const ids of fan.rows) {
    const row = ids.map((id) => nodes.get(id)!);
    const busY = row[0]!.y - FAN_ROW_GAP / 2;
    lastBus = busY;
    const xs = row.map((n) => n.x + n.w / 2);
    parts.push(`M${round(Math.min(mid, ...xs))},${round(busY)}H${round(Math.max(mid, ...xs))}`);
    for (const n of row) parts.push(`M${round(n.x + n.w / 2)},${round(busY)}V${round(n.y)}`);
  }
  parts.unshift(`M${round(mid)},${round(at.y)}V${round(lastBus)}`);
  return parts.join("");
}

// ---------------------------------------------------------------- links

type Side = "top" | "bottom" | "left" | "right";
const across = (s: Side) => s === "left" || s === "right";

/**
 * Which sides a link leaves and enters by: down, up, or an arch over the top within a row.
 * `sideways` (beads level with each other around a bead) runs it straight across instead.
 */
export function linkSides(a: Rect, b: Rect, sideways = false): [Side, Side] {
  if (sideways && b.x >= a.x + a.w) return ["right", "left"];
  if (sideways && a.x >= b.x + b.w) return ["left", "right"];
  if (b.y >= a.y + a.h) return ["bottom", "top"];
  if (a.y >= b.y + b.h) return ["top", "bottom"];
  return ["top", "top"];
}

/**
 * Spread `n` anchors along a node edge, ordered by where the other ends are,
 * keeping clear of the middle where the tree line meets the node.
 */
export function spreadAnchors(r: Rect, n: number): number[] {
  const lo = r.x + r.w * 0.14;
  const hi = r.x + r.w * 0.86;
  const mid = r.x + r.w / 2;
  return Array.from({ length: n }, (_, i) => {
    const x = lo + ((hi - lo) * (i + 1)) / (n + 1);
    return Math.abs(x - mid) < 10 ? mid + (x <= mid ? -14 : 14) : x;
  });
}

/** Spread `n` anchors down a node's left or right edge, ordered by where the other ends are. */
export function spreadAcross(r: Rect, n: number): number[] {
  const lo = r.y + r.h * 0.2;
  const hi = r.y + r.h * 0.8;
  return Array.from({ length: n }, (_, i) => lo + ((hi - lo) * (i + 1)) / (n + 1));
}

/** `sideways(from, to)`: the pair is level (around a bead), so its link runs across; see linkSides. */
export function linkPaths(
  model: GraphModel,
  prep: Pick<Prepared, "kids" | "box" | "fans">,
  placed: Map<string, Rect>,
  nodes: Map<string, Rect>,
  sideways: (from: string, to: string) => boolean = () => false,
): LinkPath[] {
  // Child edges no bus draws (see busTargets) are drawn as curves too.
  const drawn = new Set<string>();
  for (const [parent, targets] of busTargets(prep, placed, nodes)) {
    const boxes = new Set(targets.map((t) => t.id));
    for (const id of prep.kids.get(parent) ?? []) if (boxes.has(prep.box.get(id) ?? id)) drawn.add(`child:${id}`);
  }
  const edges = model.edges.filter((e) => nodes.has(e.from) && nodes.has(e.to) && !drawn.has(e.id));

  const slots = new Map<string, { edge: GraphEdge; end: "from" | "to"; other: number }[]>();
  const sidesOf = new Map<string, [Side, Side]>();
  for (const e of edges) {
    const a = nodes.get(e.from)!;
    const b = nodes.get(e.to)!;
    const sides = linkSides(a, b, sideways(e.from, e.to));
    sidesOf.set(e.id, sides);
    const push = (node: string, side: Side, end: "from" | "to", o: Rect) => {
      const key = `${node}:${side}`;
      const other = across(side) ? o.y + o.h / 2 : o.x + o.w / 2;
      slots.set(key, [...(slots.get(key) ?? []), { edge: e, end, other }]);
    };
    push(e.from, sides[0], "from", b);
    push(e.to, sides[1], "to", a);
  }
  // Along the edge each link leaves by: x on the top or bottom, y on the left or right.
  const anchor = new Map<string, number>();
  for (const [key, list] of slots) {
    const node = key.slice(0, key.lastIndexOf(":"));
    const side = key.slice(key.lastIndexOf(":") + 1) as Side;
    list.sort((p, q) => p.other - q.other || compareIds(p.edge.id, q.edge.id));
    const r = nodes.get(node)!;
    const at = across(side) ? spreadAcross(r, list.length) : spreadAnchors(r, list.length);
    list.forEach((s, i) => anchor.set(`${s.edge.id}:${s.end}`, at[i]!));
  }
  const point = (r: Rect, side: Side, along: number): Point =>
    side === "left"
      ? { x: r.x, y: along }
      : side === "right"
        ? { x: r.x + r.w, y: along }
        : { x: along, y: side === "top" ? r.y : r.y + r.h };
  return edges.map((edge) => {
    const [sa, sb] = sidesOf.get(edge.id)!;
    const p0 = point(nodes.get(edge.from)!, sa, anchor.get(`${edge.id}:from`)!);
    const p3 = point(nodes.get(edge.to)!, sb, anchor.get(`${edge.id}:to`)!);
    return { edge, d: curve(p0, p3, sa, sb) };
  });
}

export function curve(p0: Point, p3: Point, sa: Side, sb: Side): string {
  let c1: Point;
  let c2: Point;
  if (across(sa)) {
    const dx = Math.max(24, Math.abs(p3.x - p0.x) / 2);
    const s = sa === "right" ? 1 : -1;
    c1 = { x: p0.x + s * dx, y: p0.y };
    c2 = { x: p3.x - s * dx, y: p3.y };
  } else if (sa === "top" && sb === "top") {
    const h = Math.min(90, Math.max(28, Math.abs(p3.x - p0.x) * 0.25));
    const top = Math.min(p0.y, p3.y) - h;
    c1 = { x: p0.x, y: top };
    c2 = { x: p3.x, y: top };
  } else {
    const dy = Math.max(24, Math.abs(p3.y - p0.y) / 2);
    const s = sa === "bottom" ? 1 : -1;
    c1 = { x: p0.x, y: p0.y + s * dy };
    c2 = { x: p3.x, y: p3.y - s * dy };
  }
  const f = (p: Point) => `${round(p.x)},${round(p.y)}`;
  return `M${f(p0)}C${f(c1)} ${f(c2)} ${f(p3)}`;
}

// ---------------------------------------------------------------- run

/** Anything with ELK's layout(): the worker build in the app, the bundled build in tests. */
export interface ElkLike {
  layout(graph: ElkNode): Promise<ElkNode>;
}

export async function layoutGraph(model: GraphModel, elk: ElkLike): Promise<GraphLayout> {
  const prep = prepareLayout(model);
  const t0 = performance.now();
  const out = await elk.layout(prep.elk);
  return finishLayout(model, prep, out, performance.now() - t0);
}
