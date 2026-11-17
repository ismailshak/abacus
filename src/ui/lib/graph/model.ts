/**
 * Beads to a graph model: which beads are nodes and how they are linked. Pure;
 * layout.ts positions the result and GraphOverlay draws it.
 *
 * Two scopes share one model:
 *   epic  every descendant of a bead (by parent) under it as the root, plus
 *         beads outside the tree linked to a member, as ghosts.
 *   bead  one bead and its neighbours within 1 or 2 hops, where a hop is any
 *         link or a parent/child step. Tree steps keep going one way: up from
 *         the parent to the grandparent, down from a child to grandchildren, and
 *         never from a bead reached by a link, so 2 hops shows no siblings and
 *         no blockers' children.
 */
import type { GraphIndex } from "../../../shared/graph.ts";
import type { Bead } from "../../../shared/types.ts";

export type GraphScope = { kind: "epic"; id: string } | { kind: "bead"; id: string; hops?: 1 | 2 };

/** "child" is the parent/child tree line; the rest are bd dependency types. */
export type EdgeKind = "child" | "blocks" | "related" | "discovered-from" | "supersedes";

export const LINK_KINDS: readonly Exclude<EdgeKind, "child">[] = ["blocks", "related", "discovered-from", "supersedes"];

export interface GraphNode {
  id: string;
  bead: Bead;
  /** Outside the scope, shown because it is linked to a bead inside it. */
  ghost: boolean;
  /** Parent within this graph (a tree edge runs from it), or null. */
  parent: string | null;
}

/**
 * Directions read like the legend: blocks runs blocker -> blocked;
 * discovered-from runs from the bead to what it was discovered from;
 * supersedes runs from the newer bead to the one it replaces. related has no
 * direction (from < to by id, one edge per pair).
 */
export interface GraphEdge {
  id: string;
  kind: EdgeKind;
  from: string;
  to: string;
}

export interface GraphModel {
  scope: GraphScope;
  root: string;
  /** Root first, then breadth first by tree; ghosts last. */
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Closed beads left out because closed beads are hidden (see GraphOptions), else 0. */
  hiddenClosed: number;
}

export interface GraphOptions {
  /**
   * Show closed beads (default true). Hidden, closed beads and their edges drop out, except the
   * scope's root, and in an epic a closed bead with a shown descendant (so the tree stays
   * connected). Around a bead, a hidden bead is not walked through, so it reaches nothing further.
   */
  showClosed?: boolean;
}

function linkKind(type: string): Exclude<EdgeKind, "child"> {
  return (LINK_KINDS as readonly string[]).includes(type) ? (type as Exclude<EdgeKind, "child">) : "related";
}

/** The edge for "`bead` depends on `target` with `type`", pointed as GraphEdge documents. */
function linkEdge(bead: string, target: string, type: string): GraphEdge {
  const kind = linkKind(type);
  let from = bead;
  let to = target;
  if (kind === "blocks") [from, to] = [target, bead];
  else if (kind === "related" && to < from) [from, to] = [to, from];
  return { id: `${kind}:${from}>${to}`, kind, from, to };
}

/** Every link touching `id`, both directions, to beads that exist. */
function linksOf(id: string, index: GraphIndex): GraphEdge[] {
  const out: GraphEdge[] = [];
  const bead = index.byId.get(id);
  for (const d of bead?.dependencies ?? []) {
    if (d.depends_on_id !== id && index.byId.has(d.depends_on_id)) out.push(linkEdge(id, d.depends_on_id, d.type));
  }
  for (const other of index.dependents.get(id) ?? []) {
    if (other === id) continue;
    for (const d of index.byId.get(other)?.dependencies ?? []) {
      if (d.depends_on_id === id) out.push(linkEdge(other, id, d.type));
    }
  }
  return out;
}

/** Natural order for ids like w-ao8.2 and w-ao8.10. */
export const compareIds = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });

export function buildGraph(scope: GraphScope, index: GraphIndex, options: GraphOptions = {}): GraphModel | null {
  const root = index.byId.get(scope.id);
  if (!root) return null;
  const showClosed = options.showClosed ?? true;
  const build = (show: boolean) =>
    scope.kind === "epic" ? epicGraph(scope, root, index, show) : beadGraph(scope, root, index, show);
  const model = build(showClosed);
  if (!showClosed) {
    const shown = new Set(model.nodes.map((n) => n.id));
    model.hiddenClosed = build(true).nodes.filter((n) => !shown.has(n.id) && n.bead.status === "closed").length;
  }
  return model;
}

function epicGraph(scope: GraphScope, root: Bead, index: GraphIndex, showClosed: boolean): GraphModel {
  const nodes: GraphNode[] = [{ id: root.id, bead: root, ghost: false, parent: null }];
  const members = new Set([root.id]);
  // Breadth first so a parent always precedes its children.
  for (let i = 0; i < nodes.length; i++) {
    const parent = nodes[i]!;
    const kids = [...(index.children.get(parent.id) ?? [])].sort(compareIds);
    for (const id of kids) {
      const bead = index.byId.get(id);
      if (!bead || members.has(id)) continue;
      members.add(id);
      nodes.push({ id, bead, ghost: false, parent: parent.id });
    }
  }
  if (!showClosed) {
    // A closed bead stays only while something under it does; parents precede children, so walk backwards.
    const keep = new Set([root.id]);
    for (let i = nodes.length - 1; i > 0; i--) {
      const n = nodes[i]!;
      if (n.bead.status !== "closed" || keep.has(n.id)) {
        keep.add(n.id);
        if (n.parent) keep.add(n.parent);
      }
    }
    for (let i = nodes.length - 1; i > 0; i--) if (!keep.has(nodes[i]!.id)) nodes.splice(i, 1);
    members.clear();
    for (const n of nodes) members.add(n.id);
  }
  const edges = new Map<string, GraphEdge>();
  for (const n of nodes) if (n.parent) edges.set(`child:${n.id}`, childEdge(n.parent, n.id));
  const ghosts = new Set<string>();
  for (const id of members) {
    for (const e of linksOf(id, index)) {
      const other = e.from === id ? e.to : e.from;
      if (!showClosed && !members.has(other) && index.byId.get(other)?.status === "closed") continue;
      if (!members.has(other)) ghosts.add(other);
      edges.set(e.id, e);
    }
  }
  for (const id of [...ghosts].sort(compareIds)) {
    nodes.push({ id, bead: index.byId.get(id)!, ghost: true, parent: null });
  }
  return { scope, root: root.id, nodes, edges: [...edges.values()], hiddenClosed: 0 };
}

function childEdge(parent: string, child: string): GraphEdge {
  return { id: `child:${child}`, kind: "child", from: parent, to: child };
}

function beadGraph(
  scope: GraphScope & { kind: "bead" },
  centre: Bead,
  index: GraphIndex,
  showClosed: boolean,
): GraphModel {
  const hops = scope.hops ?? 1;
  const dist = new Map([[centre.id, 0]]);
  // How each bead was reached, which decides the tree steps it may take next.
  const how = new Map<string, "centre" | "up" | "down" | "link">([[centre.id, "centre"]]);
  let frontier = [centre.id];
  for (let hop = 1; hop <= hops; hop++) {
    const next: string[] = [];
    for (const id of frontier) {
      const bead = index.byId.get(id);
      const came = how.get(id)!;
      const up = came === "centre" || came === "up";
      const down = came === "centre" || came === "down";
      const around: [string, "up" | "down" | "link"][] = [
        ...linksOf(id, index).map((e): [string, "link"] => [e.from === id ? e.to : e.from, "link"]),
        ...(up && bead?.parent ? [[bead.parent, "up"] as [string, "up"]] : []),
        ...(down ? (index.children.get(id) ?? []).map((c): [string, "down"] => [c, "down"]) : []),
      ];
      for (const [other, step] of around) {
        if (dist.has(other) || !index.byId.has(other)) continue;
        if (!showClosed && index.byId.get(other)!.status === "closed") continue;
        dist.set(other, hop);
        how.set(other, step);
        next.push(other);
      }
    }
    frontier = next;
  }
  const ids = [...dist.keys()].sort((a, b) => dist.get(a)! - dist.get(b)! || compareIds(a, b));
  const nodes: GraphNode[] = ids.map((id) => {
    const bead = index.byId.get(id)!;
    const parent = bead.parent && dist.has(bead.parent) ? bead.parent : null;
    return { id, bead, ghost: false, parent };
  });
  const edges = new Map<string, GraphEdge>();
  for (const n of nodes) {
    if (n.parent) edges.set(`child:${n.id}`, childEdge(n.parent, n.id));
    for (const e of linksOf(n.id, index)) if (dist.has(e.from) && dist.has(e.to)) edges.set(e.id, e);
  }
  return { scope, root: centre.id, nodes, edges: [...edges.values()], hiddenClosed: 0 };
}

/** Whether the bead has children, so centring on it gives a tree rather than a neighbourhood. */
export function scopeFor(id: string, index: GraphIndex): GraphScope {
  return (index.children.get(id)?.length ?? 0) > 0 ? { kind: "epic", id } : { kind: "bead", id };
}

/** "Up a scope": the tree rooted at the current root's parent, or null at the top. */
export function parentScope(model: GraphModel, index: GraphIndex): GraphScope | null {
  const parent = index.byId.get(model.root)?.parent;
  return parent && index.byId.has(parent) ? { kind: "epic", id: parent } : null;
}

/** The nearest ancestor of `id` with type epic, or null. */
export function epicOf(id: string, index: GraphIndex): string | null {
  const seen = new Set([id]);
  for (let p = index.byId.get(id)?.parent; p && !seen.has(p); p = index.byId.get(p)?.parent) {
    seen.add(p);
    if (index.byId.get(p)?.issue_type === "epic") return p;
  }
  return null;
}
