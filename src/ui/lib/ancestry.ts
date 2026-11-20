/**
 * The one walk up a bead's parent chain, shared by the epic lookups and the epic tree. Pure.
 *
 * Semantics: start at the bead's parent (never the bead itself), go nearest first, stop at a parent that is not
 * in the map (it is still reported once, with no bead, so a caller can match a bare id) and stop on a cycle.
 * Only the parent link counts; dependencies of any type are not ancestors.
 */
import type { Bead } from "../../shared/types.ts";

type Node = Pick<Bead, "id" | "parent">;

/** The ancestors of `b`, nearest first. `bead` is undefined for a parent id that is not in `byId`; the walk ends there. */
export function* ancestors<B extends Node>(
  b: Node,
  byId: ReadonlyMap<string, B>,
): Generator<{ id: string; bead: B | undefined }> {
  const seen = new Set([b.id]);
  for (let p = b.parent; p !== null && !seen.has(p);) {
    seen.add(p);
    const bead = byId.get(p);
    yield { id: p, bead };
    if (!bead) return;
    p = bead.parent;
  }
}

/** Every epic above `b`, nearest first. The bead itself is not included even when it is an epic. */
export function epicAncestors<B extends Node & Pick<Bead, "issue_type">>(b: Node, byId: ReadonlyMap<string, B>): B[] {
  const out: B[] = [];
  for (const { bead } of ancestors(b, byId)) if (bead?.issue_type === "epic") out.push(bead);
  return out;
}

/** The nearest epic above `b`, or null. */
export function nearestEpic<B extends Node & Pick<Bead, "issue_type">>(
  b: Node,
  byId: ReadonlyMap<string, B>,
): B | null {
  for (const { bead } of ancestors(b, byId)) if (bead?.issue_type === "epic") return bead;
  return null;
}

/** The nearest ancestor of `b` whose id passes `accept` (tested before the lookup, so ids missing from `byId` count). */
export function nearestAncestorWhere(
  b: Node,
  byId: ReadonlyMap<string, Node>,
  accept: (id: string) => boolean,
): string | null {
  for (const { id } of ancestors(b, byId)) if (accept(id)) return id;
  return null;
}
