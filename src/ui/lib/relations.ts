/**
 * Dependencies and children for the bead modal: grouping, the mutation each
 * "add" choice sends, and the search behind the add box. Pure.
 */
import type { GraphIndex } from "../../shared/graph.ts";
import type { Bead, Mutation } from "../../shared/types.ts";

/** Group heading per dependency type: [this bead depends on it, it depends on this bead]. */
export const DEP_LABELS: Record<string, readonly [string, string]> = {
  blocks: ["Blocked by", "Blocks"],
  related: ["Related", "Related"],
  "discovered-from": ["Discovered from", "Led to"],
  supersedes: ["Supersedes", "Superseded by"],
};

export interface DepRef {
  /** The other bead. */
  id: string;
  /** The dependency type. */
  type: string;
  /** True when the other bead depends on this one. */
  incoming: boolean;
}

export interface DepGroup {
  label: string;
  refs: DepRef[];
}

/** Every dependency of `bead` in both directions, grouped by heading in a stable order. */
export function groupDependencies(bead: Bead, index: Pick<GraphIndex, "byId" | "dependents">): DepGroup[] {
  const groups = new Map<string, DepRef[]>();
  const add = (label: string, ref: DepRef) => {
    const list = groups.get(label);
    if (list) list.push(ref);
    else groups.set(label, [ref]);
  };
  for (const d of bead.dependencies)
    add((DEP_LABELS[d.type] ?? [d.type, d.type])[0], { id: d.depends_on_id, type: d.type, incoming: false });
  for (const otherId of new Set(index.dependents.get(bead.id) ?? [])) {
    for (const d of index.byId.get(otherId)?.dependencies ?? []) {
      if (d.depends_on_id === bead.id)
        add((DEP_LABELS[d.type] ?? [d.type, d.type])[1], { id: otherId, type: d.type, incoming: true });
    }
  }
  const order = Object.values(DEP_LABELS).flatMap(([a, b]) => [a, b]);
  const rank = (label: string) => (order.includes(label) ? order.indexOf(label) : order.length);
  return [...groups]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([label, refs]) => ({ label, refs }));
}

/** The mutation that removes one dependency shown in the list. */
export function removeDependency(bead: Pick<Bead, "id">, ref: DepRef): Mutation {
  return ref.incoming
    ? { op: "dep-remove", id: ref.id, dependsOn: bead.id }
    : { op: "dep-remove", id: bead.id, dependsOn: ref.id };
}

export type DepKind = "blocked-by" | "blocks" | "related" | "discovered-from";

export const DEP_KINDS: readonly { kind: DepKind; label: string }[] = [
  { kind: "blocked-by", label: "Blocked by" },
  { kind: "blocks", label: "Blocks" },
  { kind: "related", label: "Related to" },
  { kind: "discovered-from", label: "Discovered from" },
];

/** The dep-add mutation for "this bead <kind> other". */
export function addDependency(kind: DepKind, bead: Pick<Bead, "id">, otherId: string): Mutation {
  switch (kind) {
    case "blocked-by":
      return { op: "dep-add", id: bead.id, dependsOn: otherId, type: "blocks" };
    case "blocks":
      return { op: "dep-add", id: otherId, dependsOn: bead.id, type: "blocks" };
    case "related":
      return { op: "dep-add", id: bead.id, dependsOn: otherId, type: "related" };
    case "discovered-from":
      return { op: "dep-add", id: bead.id, dependsOn: otherId, type: "discovered-from" };
  }
}

/**
 * Beads to offer in a find-a-bead box: matches on id or title words, best first
 * (exact id, the bead's children, other ids starting with the query, id contains,
 * title), open before closed within each, children in numeric order, at most
 * `limit`. A bead that only mentions the id in its title ranks with title
 * matches, below every id match. `exclude` holds ids that must not appear (the bead itself and the
 * ones it is already linked to).
 */
export function searchBeads(query: string, beads: Iterable<Bead>, exclude: ReadonlySet<string>, limit = 8): Bead[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const words = q.split(/\s+/);
  const scored: [number, Bead][] = [];
  for (const b of beads) {
    if (exclude.has(b.id)) continue;
    const id = b.id.toLowerCase();
    const title = b.title.toLowerCase();
    let score: number;
    if (id === q) score = 0;
    else if (id.startsWith(`${q}.`)) score = 1;
    else if (id.startsWith(q)) score = 2;
    else if (id.includes(q)) score = 3;
    else if (words.every((w) => title.includes(w) || id.includes(w))) score = 4;
    else continue;
    scored.push([score * 2 + (b.status === "closed" ? 1 : 0), b]);
  }
  return scored
    .sort(([a, x], [b, y]) => a - b || x.id.localeCompare(y.id, "en", { numeric: true }))
    .slice(0, limit)
    .map(([, bead]) => bead);
}
