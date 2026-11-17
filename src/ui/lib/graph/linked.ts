/** Which beads sit at the other end of the focused bead's links, and by which kind of link. Pure. */
import { LINK_KINDS, type EdgeKind, type GraphEdge } from "./model.ts";

/**
 * Every bead joined to `focus` by a link edge (tree edges are not links), mapped to the kind of link.
 * A bead joined by several kinds gets the first in LINK_KINDS order (blocks, then the legend's order).
 */
export function linkedKinds(edges: readonly GraphEdge[], focus: string | null): Map<string, EdgeKind> {
  const out = new Map<string, EdgeKind>();
  if (focus === null) return out;
  const rank = (k: EdgeKind) => LINK_KINDS.indexOf(k as (typeof LINK_KINDS)[number]);
  for (const e of edges) {
    if (e.kind === "child" || (e.from !== focus && e.to !== focus)) continue;
    const other: string = e.from === focus ? e.to : e.from;
    if (other === focus) continue;
    const had = out.get(other);
    if (had === undefined || rank(e.kind) < rank(had)) out.set(other, e.kind);
  }
  return out;
}
