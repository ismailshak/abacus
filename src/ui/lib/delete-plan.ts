/**
 * What deleting a bead would take with it, for the confirm dialog and the
 * delete mutation. Pure.
 */
import { descendantIds, type GraphIndex } from "../../shared/graph.ts";
import type { Mutation } from "../../shared/types.ts";

export interface DeletePlan {
  /** The bead and every descendant by parent links, the bead first. */
  ids: string[];
  /** Descendants that go with it. */
  children: number;
  /** Beads outside `ids` that depend on a deleted bead or that a deleted bead depends on; they lose that link. */
  unlinked: string[];
}

export function deletePlan(id: string, index: Pick<GraphIndex, "byId" | "children" | "dependents">): DeletePlan {
  const descendants = descendantIds(id, index.children);
  const ids = [id, ...descendants];
  const gone = new Set(ids);
  const unlinked = new Set<string>();
  for (const x of ids) {
    for (const dependent of index.dependents.get(x) ?? []) if (!gone.has(dependent)) unlinked.add(dependent);
    for (const d of index.byId.get(x)?.dependencies ?? [])
      if (!gone.has(d.depends_on_id) && index.byId.has(d.depends_on_id)) unlinked.add(d.depends_on_id);
  }
  return { ids, children: descendants.length, unlinked: [...unlinked].sort() };
}

/** The mutation that carries out a plan. */
export function deleteMutation(id: string, plan: DeletePlan): Mutation {
  return { op: "delete", id, ...(plan.children > 0 ? { withChildren: true } : {}) };
}

/** "Delete proj-1 and 2 child beads" style summary lines for the confirm dialog. */
export function impactLines(plan: DeletePlan): string[] {
  const lines: string[] = [];
  if (plan.children > 0) lines.push(`Also deletes ${plan.children} child bead${plan.children === 1 ? "" : "s"}.`);
  if (plan.unlinked.length > 0)
    lines.push(`Unlinks ${plan.unlinked.length} other bead${plan.unlinked.length === 1 ? "" : "s"}.`);
  return lines;
}
