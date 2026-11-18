/**
 * App-wide UI state shared between the board and the dialogs.
 *
 * `openBead(id)` is the hook for showing a bead: the board calls it on Enter
 * or click, and BeadModal.svelte renders whatever `ui.openId` names.
 */

import type { KeyScope } from "./keys.ts";
import { headerParent } from "./nesting.ts";

export const ui = $state<{
  /** The bead shown in the modal, or null. */
  openId: string | null;
  /** The card or group header with keyboard focus (also the one the modal follows with j/k). A header's id is its key, hdr:<parentId>:<laneKey>. */
  focusId: string | null;
  helpOpen: boolean;
  /** The context the help dialog was opened from (set by Shell when helpOpen turns true); the dialog leads with its keys. */
  helpScope: KeyScope;
  /** The help dialog's Elsewhere section is unfolded. Folded again each time the dialog opens. */
  helpElsewhere: boolean;
}>({ openId: null, focusId: null, helpOpen: false, helpScope: "board", helpElsewhere: false });

/** Show a bead in the modal. Focus goes to the bead too, or to `focus` (a group header opens its parent but keeps the focus). */
export function openBead(id: string, focus: string = id): void {
  ui.focusId = focus;
  ui.openId = id;
}

/** The bead keys act on: the one shown, else the focused card, or the parent of the focused group header. */
export function focusedBeadId(): string | null {
  const id = ui.openId ?? ui.focusId;
  return id === null ? null : (headerParent(id) ?? id);
}

export function closeBead(): void {
  ui.openId = null;
}
