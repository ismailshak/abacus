/**
 * Mutations from the bead modal, with failures shown where the user is looking:
 * a text conflict inline in its section, a refused claim or close as a notice
 * with a force button, anything else as a toast. Pure rules are in text-edit.ts.
 */
import type { Mutation, TextField } from "../../shared/types.ts";
import type { BoardStore } from "./store.svelte.ts";
import { showToast } from "./toasts.svelte.ts";
import { classifyFailure, conflictKey, isChange, reapply, textMutation, type Conflict } from "./text-edit.ts";

export interface Notice {
  id: string;
  message: string;
  label: string;
  retry: Mutation;
}

export class BeadActions {
  notice = $state<Notice | null>(null);
  conflicts = $state.raw<Readonly<Record<string, Conflict>>>({});

  constructor(private readonly store: BoardStore) {}

  conflictFor(id: string, field: TextField): Conflict | undefined {
    return this.conflicts[conflictKey(id, field)];
  }

  #setConflict(c: Conflict | null, id: string, field: TextField): void {
    const next = { ...this.conflicts };
    if (c) next[conflictKey(id, field)] = c;
    else delete next[conflictKey(id, field)];
    this.conflicts = next;
  }

  /** Send a mutation and present a failure. Resolves true when bd accepted it. */
  async run(m: Mutation): Promise<boolean> {
    const res = await this.store.mutate(m, { quiet: true });
    if (res.ok) {
      if (this.notice?.id === m.id) this.notice = null;
      return true;
    }
    const failure = classifyFailure(m, res.error);
    switch (failure.kind) {
      case "conflict":
        this.#setConflict(failure.conflict, m.id, failure.conflict.field);
        break;
      case "force":
        this.notice = { id: m.id, message: failure.message, label: failure.label, retry: failure.retry };
        break;
      case "toast":
        showToast(failure.message, { tone: "error" });
        break;
    }
    return false;
  }

  /** Save an edited text field; `base` is the value the edit started from. No-ops when nothing changed. */
  async saveText(id: string, field: TextField, value: string, base: string): Promise<boolean> {
    if (!isChange(field, value, base)) return true;
    this.#setConflict(null, id, field);
    return this.run(textMutation(id, field, value, base));
  }

  /** Send the user's value again on top of what bd has now. */
  async reapplyConflict(c: Conflict): Promise<void> {
    this.#setConflict(null, c.id, c.field);
    await this.run(reapply(c, this.store.beads.get(c.id)));
  }

  discardConflict(c: Conflict): void {
    this.#setConflict(null, c.id, c.field);
  }

  async retryNotice(): Promise<void> {
    const n = this.notice;
    if (!n) return;
    this.notice = null;
    await this.run(n.retry);
  }

  dismissNotice(): void {
    this.notice = null;
  }
}
