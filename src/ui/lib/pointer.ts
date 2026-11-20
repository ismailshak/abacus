/**
 * What a pointer press means, from its button and modifiers. On macOS a Ctrl-click (button 0 with
 * ctrlKey) is a right-click: it belongs to the context menu, so it must never start a drag or a pan.
 * Starting one would preventDefault the press, and WebKit then shows its own menu instead of sending the
 * page a contextmenu event.
 */

export interface Press {
  /** The button pressed: 0 primary, 1 middle, 2 secondary. */
  button: number;
  ctrlKey: boolean;
}

/** A press that opens a context menu: a right-click, or a Ctrl-click. */
export function isContextPress(p: Press): boolean {
  return p.button === 2 || (p.button === 0 && p.ctrlKey);
}

/** A plain primary press, the only kind that can pick up a card to drag it. */
export function isPlainPress(p: Press): boolean {
  return p.button === 0 && !p.ctrlKey;
}

/**
 * Whether a press on the graph canvas starts a pan. A middle press pans from anywhere and a primary
 * press only from the empty canvas (so clicks on nodes still open them); never from the legend, and
 * never with Ctrl held.
 */
export function startsGraphPan(p: Press & { onLegend: boolean; onNode: boolean }): boolean {
  if (p.onLegend || p.ctrlKey) return false;
  return p.button === 1 || (p.button === 0 && !p.onNode);
}
