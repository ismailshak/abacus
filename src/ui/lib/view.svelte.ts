/**
 * The showing view and the Big Picture's pane state. Shell reads the view from
 * the URL hash at start and on popstate (Back and Forward); `setView` changes it
 * and adds a history entry, so Back returns to the previous view.
 */
import { tick } from "svelte";
import { boardFocus } from "./filters.svelte.ts";
import { hashForView, viewFromHash, type BigPicturePane, type View } from "./view.ts";

export const route = $state<{ view: View }>({ view: "board" });

export const bigPicture = $state<{
  /** The needs-attention drawer is open (it opens each time the view is entered). */
  drawerOpen: boolean;
  /** Where keys act: the epic tree or the drawer. See viewScope in view.ts. */
  pane: BigPicturePane;
}>({ drawerOpen: true, pane: "drawer" });

function enter(view: View): void {
  if (route.view === view) return;
  route.view = view;
  if (view === "big-picture") {
    bigPicture.drawerOpen = true;
    bigPicture.pane = "drawer";
  }
}

/** Follow the URL hash: at start and on popstate. */
export function readView(): void {
  enter(viewFromHash(location.hash));
}

/** Show a view, adding a history entry. The query string (filters) is kept. */
export function setView(view: View): void {
  if (route.view === view) return;
  enter(view);
  history.pushState(history.state, "", `${location.pathname}${location.search}${hashForView(view)}`);
}

/** Switch views from a key or the top bar's switcher. On the board, keyboard focus returns to the card that had it. */
export function showView(view: View): void {
  setView(view);
  if (view === "board") void tick().then(() => boardFocus.to("current"));
}

/**
 * Set by the epic tree while it is mounted (w-l71.3): move keyboard focus into the tree, to the row
 * that had it. The drawer calls it when focus leaves the drawer. A plain object, not reactive.
 */
export const treeFocus: { to: () => void } = { to: () => {} };
