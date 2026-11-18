/**
 * Which section of the bead modal is being read, and where `[` and `]` jump. Pure; SectionIndex
 * measures the page and applies it. `tops` are the sections' top edges and `line` the reading line
 * (just under the sticky index), in the same coordinates (viewport px).
 */

/** How far under the sticky index a jumped-to section's top lands. */
export const READ_GAP = 16;
/** A section whose top is this close to the reading line counts as at it, so a jump never lands "just short" of one. */
export const SLACK = 24;

/**
 * The section being read: the last one whose top has reached the reading line (the first while none has).
 * At the very end of the scroll the last sections may never reach the line, so the last section whose top
 * is on screen (above `bottom`, the column's bottom edge) wins if it is later. -1 with no sections.
 */
export function currentSection(tops: readonly number[], line: number, atEnd = false, bottom = Infinity): number {
  if (tops.length === 0) return -1;
  let current = 0;
  tops.forEach((top, i) => {
    if (top <= line + SLACK) current = i;
  });
  if (atEnd) {
    tops.forEach((top, i) => {
      if (top < bottom && i > current) current = i;
    });
  }
  return current;
}

/**
 * How much space to leave below the last section so it can scroll up to the reading line: the room under
 * the line (`avail`) less the height of everything from the last section's top to the content's end.
 * Never negative.
 */
export function tailSpace(avail: number, tailHeight: number): number {
  return Math.max(0, Math.ceil(avail - tailHeight));
}

/**
 * The section `]` (dir 1) or `[` (dir -1) goes to, or -1 for none. Forward is the first section below the
 * reading line; back is the last one above it, so from the middle of a section `[` goes to its start.
 * `pinned` is the section the last jump went to: short sections at the end never reach the line, so
 * the steps count from it instead.
 */
export function stepSection(tops: readonly number[], line: number, dir: 1 | -1, pinned: number | null = null): number {
  if (pinned !== null) {
    const i = pinned + dir;
    return i >= 0 && i < tops.length ? i : -1;
  }
  if (dir === 1) return tops.findIndex((top) => top > line + SLACK);
  return tops.findLastIndex((top) => top < line - SLACK);
}
