/**
 * Requests from the keyboard (and the board) to the bead modal: start editing a
 * field, or show the delete confirm. Kept apart from ui.svelte.ts so the modal
 * owns them. BeadModal.svelte consumes (clears) a request once it has acted.
 */
import type { TextField } from "../../shared/types.ts";

export const modalRequests = $state<{
  edit: { id: string; field: TextField } | null;
  confirmDelete: string | null;
}>({ edit: null, confirmDelete: null });

export function requestEdit(id: string, field: TextField): void {
  modalRequests.edit = { id, field };
}

export function requestDelete(id: string): void {
  modalRequests.confirmDelete = id;
}
