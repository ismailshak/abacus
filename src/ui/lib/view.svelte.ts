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
  /** The needs-attention drawer is open (on entering the view, only if something is overdue or due soon). */
  drawerOpen: boolean;
  /** Where keys act: the epic tree or the drawer. See viewScope in view.ts. */
  pane: BigPicturePane;
}>({ drawerOpen: false, pane: "tree" });

/**
 * Set by the shell: whether anything is overdue or due soon (anythingDue in attention.ts), or null while
 * the beads haven't loaded. A plain object, not reactive.
 */
export const attentionDue: { check: () => boolean | null } = { check: () => null };

/**
 * Set by the drawer while it is mounted: open it, make it the active pane and focus it. Used when the
 * entry decision comes after the drawer mounted (a cold load straight to #big-picture). A plain object,
 * not reactive.
 */
export const drawerFocus: { to: () => void } = { to: () => {} };

/** The view was entered before the beads loaded, so the drawer decision waits for them. */
let undecided = false;

/**
 * Entering the Big Picture opens the drawer, focused, only when something is overdue or due soon;
 * otherwise it starts closed with the tree active. Decided on entry only: the drawer doesn't open or close
 * itself later as beads change.
 */
function decideDrawer(): void {
  const due = attentionDue.check();
  undecided = due === null;
  bigPicture.drawerOpen = due === true;
  bigPicture.pane = due === true ? "drawer" : "tree";
}

function enter(view: View): void {
  if (route.view === view) return;
  route.view = view;
  if (view === "big-picture") decideDrawer();
}

/** The beads have loaded: make the drawer decision an entry before then put off. */
export function beadsLoaded(): void {
  if (!undecided) return;
  undecided = false;
  if (route.view !== "big-picture") return;
  decideDrawer();
  if (bigPicture.drawerOpen) drawerFocus.to();
}

/**
 * Show the Big Picture with the needs-attention drawer open and focused, whatever is due. The desktop app calls
 * this when its daily digest notification is clicked (Shell.svelte puts it on window).
 */
export function showAttention(): void {
  undecided = false;
  setView("big-picture");
  bigPicture.drawerOpen = true;
  bigPicture.pane = "drawer";
  // A drawer that just mounted opens itself from the state above; one already showing needs focusing.
  void tick().then(() => drawerFocus.to());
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
