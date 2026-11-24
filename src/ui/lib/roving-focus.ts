/**
 * Roving focus without the DOM: a view (the board, the epic tree, the graph) keeps a logical focus key
 * that names one of its shown stops, and DOM focus follows it. These are the decisions; the reactive
 * wiring is RovingFocus in lib/roving-focus.svelte.ts. Unit tested in test/ui-roving-focus.test.ts.
 */

/** How a view keeps its focus key on a shown stop. `P` is where a stop sits, remembered for when it goes. */
export interface FocusRule<P = true> {
  /** Where `key` sits among the shown stops, or null when it is not shown. */
  locate(key: string): P | null;
  /**
   * The stop that takes focus when the key is null or not shown, given where the key was last seen.
   * Returning the key unchanged leaves it as it is.
   */
  fallback(key: string | null, last: P | null): string | null;
}

export interface Settled<P> {
  key: string | null;
  /** Where the key was last seen on a shown stop (feed it back in next time). */
  last: P | null;
}

/** Keep `key` on a shown stop after the stops change: it stays when shown, else the rule's fallback takes over. */
export function settle<P>(key: string | null, last: P | null, rule: FocusRule<P>): Settled<P> {
  const at = key === null ? null : rule.locate(key);
  if (at !== null) return { key, last: at };
  return { key: rule.fallback(key, last), last };
}

export interface SyncState {
  /** A dialog or a drag holds focus: leave DOM focus alone, even when asked. */
  paused: boolean;
  /** Asked for explicitly, by a key move or a click on a stop. */
  force: boolean;
  /** The view wants DOM focus to follow on its own: the user is working in it. */
  follows: boolean;
}

/** Whether DOM focus should move to the focus key now. */
export function shouldSync(s: SyncState): boolean {
  return !s.paused && (s.force || s.follows);
}
