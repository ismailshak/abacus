/**
 * Which bead r opens the graph around on the board. It succeeds the hold-r peek (retired in e7ac51e), which
 * had to keep its anchor steady while r was held; r is now a single press, so the choice is made once:
 * the open bead, else the hovered card when the pointer moved since the focus did, else the focused card.
 */

/** The data attributes of the element under the pointer: a card has `id`; a group header also has `open`. */
export interface HoverEl {
  id?: string | undefined;
  open?: string | undefined;
}

/** The bead a hovered element stands for: a group header stands for its parent. */
export function hoveredBead(el: HoverEl | null): string | null {
  return el ? (el.open ?? el.id ?? null) : null;
}

/** Tracks the hovered card and when the pointer and the focus last moved. Times are any monotonic clock. */
export class GraphTarget {
  #hover: string | null = null;
  #hoverAt = 0;
  #focusAt = 0;

  /** The pointer moved, over `id` (null over no card). */
  hover(id: string | null, at: number): void {
    this.#hover = id;
    this.#hoverAt = at;
  }

  /** The pointer left the board: no card is hovered. */
  leave(): void {
    this.#hover = null;
  }

  /** The focus moved to a card (a click, Tab, or a menu opened on it). */
  focus(at: number): void {
    this.#focusAt = at;
  }

  /**
   * The bead r acts on. `focused` is the focused card's bead (or a focused header's parent); `exists`
   * says whether a bead is still in the store (the hovered card may have gone).
   */
  pick(s: { openId: string | null; focused: string | null; exists: (id: string) => boolean }): string | null {
    if (s.openId !== null) return s.openId;
    if (this.#hover !== null && this.#hoverAt >= this.#focusAt && s.exists(this.#hover)) return this.#hover;
    return s.focused;
  }
}
