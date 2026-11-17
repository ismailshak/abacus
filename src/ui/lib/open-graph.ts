/**
 * The hooks for opening the dependency graph (lib/graph): `r` on a needs-attention
 * row, `r` on a board card or in the bead modal, and the modal's Graph button call `graphHook.aroundBead(id)`,
 * which opens that bead's one-hop neighbourhood, and `r` on an epic in the epic tree
 * calls `graphHook.forEpic(id)`, which opens the epic and its descendants.
 */
import { openGraph } from "./graph/graph.svelte.ts";

export const graphHook: { aroundBead: (id: string) => void; forEpic: (id: string) => void } = {
  aroundBead: (id) => openGraph({ kind: "bead", id, hops: 1 }, id),
  forEpic: (id) => openGraph({ kind: "epic", id }),
};
