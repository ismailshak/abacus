/**
 * Which graph is open, if any. The overlay (GraphOverlay.svelte) shows while
 * `graph.scope` is set; the key scope is "graph" then (unless a dialog is on top).
 *
 *   openGraph({ kind: "epic", id })            an epic (or any bead with children) as a tree
 *   openGraph({ kind: "bead", id, hops: 2 })   the neighbourhood of one bead
 *
 * `focus` picks the node focused on open (default: the scope's bead).
 */
import type { GraphScope } from "./model.ts";

export const graph = $state<{ scope: GraphScope | null; focus: string | null }>({ scope: null, focus: null });

export function openGraph(scope: GraphScope, focus?: string): void {
  graph.scope = scope;
  graph.focus = focus ?? scope.id;
}

export function closeGraph(): void {
  graph.scope = null;
  graph.focus = null;
}
