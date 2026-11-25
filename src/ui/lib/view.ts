/**
 * Which top-level view is showing, and which keymap scope that gives. Pure; the
 * reactive state and the history calls live in view.svelte.ts.
 *
 * The view is in the URL hash, so a reload stays on it: no hash is the board,
 * "#big-picture" the Big Picture. Filters stay in the query string (filter.ts).
 */
import type { KeyScope } from "./keys.ts";

export type View = "board" | "big-picture";

/** The pane of the Big Picture that keys act on: the epic tree, or the needs-attention drawer. */
export type BigPicturePane = "tree" | "drawer";

const BIG_PICTURE_HASH = "#big-picture";

/** The view a location hash names. Anything unknown is the board. */
export function viewFromHash(hash: string): View {
  return hash === BIG_PICTURE_HASH ? "big-picture" : "board";
}

/** The hash for a view: "" for the board, so its URL stays clean. */
export function hashForView(view: View): string {
  return view === "big-picture" ? BIG_PICTURE_HASH : "";
}

export interface ScopeState {
  /** The settings dialog is open; it sits above everything, the help dialog included. */
  settingsOpen?: boolean;
  helpOpen: boolean;
  /** The go-to-bead box is open; it sits over the bead modal and the graph, under help and settings. */
  gotoOpen?: boolean;
  modalOpen: boolean;
  view: View;
  drawerOpen: boolean;
  pane: BigPicturePane;
  /** The dependency graph overlay is open (lib/graph). */
  graphOpen?: boolean;
}

/** The scope a view's own keys run in, ignoring dialogs: "board", or the Big Picture's "tree" or "attention". */
export function viewScope(s: Pick<ScopeState, "view" | "drawerOpen" | "pane">): "board" | "tree" | "attention" {
  if (s.view === "board") return "board";
  return s.drawerOpen && s.pane === "drawer" ? "attention" : "tree";
}

/** The scope key presses run in: an open dialog first (settings, help, the go-to box, the bead modal), then the graph overlay, then the view (see viewScope). */
export function keyScope(s: ScopeState): KeyScope {
  if (s.settingsOpen) return "settings";
  if (s.helpOpen) return "help";
  if (s.gotoOpen) return "goto";
  if (s.modalOpen) return "modal";
  if (s.graphOpen) return "graph";
  return viewScope(s);
}
