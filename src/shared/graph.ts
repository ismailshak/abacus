import type { Bead } from "./types.ts";

/** Lookups derived from a list of beads. Rebuild after each change; it is cheap for a few thousand beads. */
export interface GraphIndex {
  byId: Map<string, Bead>;
  /** parent id -> child ids */
  children: Map<string, string[]>;
  /** bead id -> ids of beads that depend on it (any non-parent dependency type) */
  dependents: Map<string, string[]>;
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function indexGraph(beads: Iterable<Bead>): GraphIndex {
  const byId = new Map<string, Bead>();
  const children = new Map<string, string[]>();
  const dependents = new Map<string, string[]>();
  for (const b of beads) {
    byId.set(b.id, b);
    if (b.parent) push(children, b.parent, b.id);
    for (const d of b.dependencies) push(dependents, d.depends_on_id, b.id);
  }
  return { byId, children, dependents };
}

/** All descendants of `id` by parent links, breadth first, excluding `id` itself. */
export function descendantIds(id: string, children: ReadonlyMap<string, readonly string[]>): string[] {
  const out: string[] = [];
  const seen = new Set([id]);
  const queue = [id];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const child of children.get(next) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      out.push(child);
      queue.push(child);
    }
  }
  return out;
}

/** Ids of the not-closed beads that block `bead` (its "blocks" dependencies). */
export function openBlockers(bead: Bead, byId: ReadonlyMap<string, Bead>): string[] {
  return bead.dependencies
    .filter((d) => d.type === "blocks" && byId.has(d.depends_on_id) && byId.get(d.depends_on_id)?.status !== "closed")
    .map((d) => d.depends_on_id);
}

/** The bead's bucket labels (normally exactly one). */
export function bucketLabels(bead: Pick<Bead, "labels">, prefix: string): string[] {
  return prefix ? bead.labels.filter((l) => l.startsWith(prefix)) : [];
}
