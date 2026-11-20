/**
 * Where board focus goes around the bead modal, as decisions on plain state (Board.svelte applies them).
 *
 * While the modal is open, j/k and followed links move the logical focus (ui.focusId) to other cards. On
 * close the dialog hands DOM focus back to the card that opened it, and Board's focusin takes that as the
 * user's choice; once that has happened (a task later), focus goes back to the card last navigated to in
 * the modal, if it is still on the board.
 */

export interface ModalState {
  /** The bead the modal shows, or null when it is closed. */
  openId: string | null;
  /** The logical focus: a card's bead id or a group header's key. */
  focusId: string | null;
}

export interface ModalFocusStep {
  /** The focus to keep in mind while the modal is open (feed it back in next time). */
  remembered: string | null;
  /** The modal just closed: restore this focus after the dialog's own restore. */
  restore: string | null;
}

/** One step, each time the modal or focus changes: remember the focus while open, hand it back once on close. */
export function modalFocusStep(remembered: string | null, s: ModalState): ModalFocusStep {
  if (s.openId !== null) return { remembered: s.focusId, restore: null };
  if (remembered !== null) return { remembered: null, restore: remembered };
  return { remembered: null, restore: null };
}

/** Whether the deferred restore still applies: the modal did not reopen meanwhile and the stop is on the board. */
export function shouldRestore(s: { modalOpen: boolean; onBoard: boolean }): boolean {
  return !s.modalOpen && s.onBoard;
}

export interface DomFocusState {
  /** The user is working on the board, so DOM focus follows the logical focus. */
  want: boolean;
  /** A pointer press or drag is in progress. */
  dragging: boolean;
  openId: string | null;
  helpOpen: boolean;
  focusId: string | null;
}

/** The stop that should hold DOM focus now, or null to leave DOM focus where it is. */
export function domFocusTarget(s: DomFocusState): string | null {
  if (!s.want || s.dragging || s.openId !== null || s.helpOpen) return null;
  return s.focusId;
}

/**
 * Whether DOM focus keeps following the board after focus leaves an element in it. `to` is where focus went:
 * elsewhere on purpose (the topbar, a dialog) stops it; within the board, or nowhere (a window blur, a card
 * re-rendering), keeps it.
 */
export function followsAfterFocusOut(want: boolean, to: "board" | "outside" | null): boolean {
  return to === "outside" ? false : want;
}
