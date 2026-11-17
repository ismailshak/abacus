/**
 * App-wide UI state shared between the board and the dialogs.
 *
 * `openBead(id)` is the hook for showing a bead: the board calls it on Enter
 * or click, and BeadModal.svelte renders whatever `ui.openId` names.
 */

export const ui = $state<{
  /** The bead shown in the modal, or null. */
  openId: string | null;
  /** The card with keyboard focus (also the one the modal follows with j/k). */
  focusId: string | null;
  helpOpen: boolean;
}>({ openId: null, focusId: null, helpOpen: false });

export function openBead(id: string): void {
  ui.focusId = id;
  ui.openId = id;
}

export function closeBead(): void {
  ui.openId = null;
}
