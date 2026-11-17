/**
 * The hook for opening the dependency graph centred on a bead: `r` on a
 * needs-attention row calls `graphHook.aroundBead(id)`. The graph view (w-l71.9)
 * replaces `aroundBead` when it lands; until then it says so in a toast.
 */
import { showToast } from "./toasts.svelte.ts";

export const graphHook: { aroundBead: (id: string) => void } = {
  aroundBead: (id) => {
    // TODO(w-l71.9): open the dependency graph around `id`.
    showToast(`The dependency graph is not built yet (${id})`);
  },
};
