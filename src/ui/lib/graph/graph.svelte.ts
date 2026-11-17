/**
 * Which graph is open, if any. The overlay (GraphOverlay.svelte) shows while
 * `graph.scope` is set; the key scope is "graph" then (unless a dialog is on top).
 *
 *   openGraph({ kind: "epic", id })            an epic (or any bead with children) as a tree
 *   openGraph({ kind: "bead", id, hops: 2 })   the neighbourhood of one bead
 *
 * `focus` picks the node focused on open (default: the scope's bead).
 */
import { readPref, writePref } from "../prefs.ts";
import type { GraphScope } from "./model.ts";

export const graph = $state<{ scope: GraphScope | null; focus: string | null }>({ scope: null, focus: null });

const SHOW_CLOSED_KEY = "abacus.graph.showClosed";

/** Whether the graph shows closed beads; its "Closed" toggle, remembered across sessions. Shown by default. */
export const graphClosed = $state<{ shown: boolean }>({ shown: readPref(SHOW_CLOSED_KEY) !== false });

/** Show (true) or hide (false) closed beads in the graph, and remember the choice. */
export function setGraphShowClosed(shown: boolean): void {
  graphClosed.shown = shown;
  writePref(SHOW_CLOSED_KEY, shown);
}

export function openGraph(scope: GraphScope, focus?: string): void {
  graph.scope = scope;
  graph.focus = focus ?? scope.id;
}

export function closeGraph(): void {
  graph.scope = null;
  graph.focus = null;
}
