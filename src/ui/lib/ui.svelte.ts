/**
 * App-wide UI state shared between the board and the dialogs.
 *
 * `openBead(id)` is the hook for showing a bead: the board calls it on Enter
 * or click, and BeadModal.svelte renders whatever `ui.openId` names.
 */

import { back, follow } from "./history.ts";
import type { KeyScope } from "./keys.ts";
import { headerParent } from "./nesting.ts";

export const ui = $state<{
  /** The bead shown in the modal, or null. */
  openId: string | null;
  /** The card or group header with keyboard focus (also the one the modal follows with j/k). A header's id is its key, hdr:<parentId>:<laneKey>. */
  focusId: string | null;
  helpOpen: boolean;
  /** The settings dialog (SettingsDialog.svelte) is open. */
  settingsOpen: boolean;
  /** The go-to-bead box (GotoDialog.svelte) is open. */
  gotoOpen: boolean;
  /** The context the help dialog was opened from (set by Shell when helpOpen turns true); the dialog leads with its keys. */
  helpScope: KeyScope;
  /** The help dialog's Elsewhere section is unfolded. Folded again each time the dialog opens. */
  helpElsewhere: boolean;
  /** The beads the modal came from by following links, oldest first; Back pops it. Cleared when the modal closes. */
  history: string[];
}>({
  openId: null,
  focusId: null,
  helpOpen: false,
  settingsOpen: false,
  gotoOpen: false,
  helpScope: "board",
  helpElsewhere: false,
  history: [],
});

/** Open the settings dialog, from its key, the menu bar or the top bar. It replaces the help dialog rather than stacking on it. */
export function openSettings(): void {
  ui.helpOpen = false;
  ui.settingsOpen = true;
}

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

/** Follow a bead link inside the open modal: the bead shown now goes on the Back stack (j/k and board opens use openBead and do not). */
export function followBead(id: string): void {
  follow(ui, id);
  ui.focusId = id;
}

/** Back to the bead the last followed link came from, skipping any that `exists` no longer reports. False when there is none. */
export function backBead(exists: (id: string) => boolean): boolean {
  if (!back(ui, exists)) return false;
  ui.focusId = ui.openId;
  return true;
}

export function closeBead(): void {
  ui.openId = null;
  ui.history = [];
}
