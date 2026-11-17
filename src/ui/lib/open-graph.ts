/**
 * The hooks for opening the dependency graph: `r` on a needs-attention row calls
 * `graphHook.aroundBead(id)`, and `r` on an epic in the epic tree calls
 * `graphHook.forEpic(id)`. The graph view (w-l71.9) replaces both when it lands;
 * until then they say so in a toast.
 */
import { showToast } from "./toasts.svelte.ts";

export const graphHook: { aroundBead: (id: string) => void; forEpic: (id: string) => void } = {
  aroundBead: (id) => {
    // TODO(w-l71.9): open the dependency graph around `id`.
    showToast(`The dependency graph is not built yet (${id})`);
  },
  forEpic: (id) => {
    // TODO(w-l71.9): open the dependency graph of epic `id` and its descendants.
    showToast(`The epic graph is not built yet (${id})`);
  },
};
