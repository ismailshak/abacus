/**
 * Delete with an undo window. bd deletes at once and cannot undo, so nothing is
 * sent until the window ends: the bead is only hidden locally (store.hold) and
 * a toast counts down. `u` or the toast's Undo button brings it back; starting
 * another delete, or the window ending, sends the real `delete` mutation.
 */
import { UndoWindow } from "./undo-window.ts";
import { deleteMutation, deletePlan } from "./delete-plan.ts";
import type { BoardStore } from "./store.svelte.ts";
import { dismissToast, showToast, updateToast } from "./toasts.svelte.ts";

export const UNDO_MS = 6000;

interface Held {
  id: string;
  window: UndoWindow;
  release: () => void;
  toastId: number;
}

let held: Held | null = null;

/** Whether a delete is waiting out its undo window. */
export function hasPendingDelete(): boolean {
  return held !== null;
}

/** Hide the bead (and its children) now and send the delete when the window ends. */
export function startDelete(store: BoardStore, id: string): void {
  flushDelete();
  if (!store.beads.has(id)) return;
  const plan = deletePlan(id, store.index);
  const m = deleteMutation(id, plan);
  const what = `${id}${plan.children > 0 ? ` and ${plan.children} child bead${plan.children === 1 ? "" : "s"}` : ""}`;
  const text = (seconds: number) => `Deleting ${what} in ${seconds}s`;
  const release = store.hold(m);
  const toastId = showToast(text(Math.ceil(UNDO_MS / 1000)), {
    action: { label: "Undo (u)", run: () => void undoDelete() },
    ms: UNDO_MS + 2000,
    drainMs: UNDO_MS,
  });
  const undoWindow = new UndoWindow(UNDO_MS, {
    onTick: (s) => updateToast(toastId, text(s)),
    onCommit: () => {
      // Release the hold, then send, in the same tick: the mutation is checked against the
      // store, which must show the bead again, and nothing renders in between.
      release();
      void store.mutate(m);
      held = null;
      dismissToast(toastId);
    },
  });
  held = { id, window: undoWindow, release, toastId };
}

/** Take back the pending delete. Returns false when there is none. */
export function undoDelete(): boolean {
  const h = held;
  if (!h || !h.window.undo()) return false;
  held = null;
  h.release();
  showToast(`Restored ${h.id}`);
  return true;
}

/** Send a pending delete now (a second delete starts, or the page is closing). */
export function flushDelete(): void {
  held?.window.commitNow();
}
