/**
 * The bead modal's find bar state (components/bead/FindBar.svelte), shared so other parts of the modal can
 * react to it: Comments shows a collapsed comment while it holds a match. The query outlives a close, so
 * Cmd/Ctrl+F brings the last search back, selected.
 */
import { findMatches, isSearchable } from "./find.ts";

export const findBar = $state({
  open: false,
  query: "",
  /** The current match, 0-based. */
  current: 0,
  total: 0,
  /** Bumped to ask the bar to focus and select its input. */
  focusSeq: 0,
});

export function openFind(): void {
  findBar.open = true;
  findBar.focusSeq++;
}

export function closeFind(): void {
  findBar.open = false;
}

/** Whether the open find bar's query occurs in `text`. */
export function findHits(text: string): boolean {
  return findBar.open && isSearchable(findBar.query) && findMatches(text, findBar.query).length > 0;
}
