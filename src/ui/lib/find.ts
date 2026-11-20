/**
 * Find in the bead modal: the pure half. FindBar.svelte gathers the modal's text into one string, finds the
 * query in it here, and maps each match back to the text nodes it came from to build highlight ranges.
 */

/** Whether a query is worth searching for: one of only spaces finds nothing. */
export const isSearchable = (query: string): boolean => query.trim() !== "";

/** Every case-insensitive match of `query` in `text`, as [start, end) offsets, in order and not overlapping. */
export function findMatches(text: string, query: string): [start: number, end: number][] {
  if (!isSearchable(query)) return [];
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  return [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
}

/** One text node's place in the joined string. */
export interface Segment {
  start: number;
  length: number;
}

/**
 * Where an offset into the joined string falls: the segment and the offset inside it. A start offset belongs to
 * the segment it begins (an offset at a boundary is the next segment's first character); an end offset to the
 * segment it closes. Null when the offset falls between segments (on a separator) or outside them all.
 */
export function locate(
  segments: readonly Segment[],
  offset: number,
  edge: "start" | "end",
): { index: number; offset: number } | null {
  for (const [index, s] of segments.entries()) {
    const inside =
      edge === "start"
        ? offset >= s.start && offset < s.start + s.length
        : offset > s.start && offset <= s.start + s.length;
    if (inside) return { index, offset: offset - s.start };
  }
  return null;
}

/** The match after (dir 1) or before (dir -1) `current`, wrapping at the ends; 0 when there are none. */
export function stepMatch(current: number, total: number, dir: 1 | -1): number {
  if (total === 0) return 0;
  return (((current + dir) % total) + total) % total;
}

/** Which match to select after a new search: the first on `restart`, else the current one kept in range (0 when none). */
export function clampCurrent(restart: boolean, current: number, total: number): number {
  return restart ? 0 : Math.min(current, Math.max(0, total - 1));
}

/** Splits matches into the current one (at most one, by position) and all the others, each in order. */
export function splitCurrent<T>(items: readonly T[], current: number): { current: T[]; rest: T[] } {
  return { current: items.filter((_, i) => i === current), rest: items.filter((_, i) => i !== current) };
}
