/**
 * Pure logic for editing a bead's text fields and reacting to failed
 * mutations: normalising drafts, the conflict a stale edit produces, and how
 * each error code should be presented. The modal wires these to the store.
 */
import type { ApiError, Bead, Mutation, TextField } from "../../shared/types.ts";

export const FIELD_LABELS: Record<TextField, string> = {
  title: "Title",
  description: "Description",
  design: "Design",
  acceptance_criteria: "Acceptance criteria",
  notes: "Notes",
};

/** The text sections under the title, in display order. Optional ones are hidden while empty. */
export const SECTIONS: readonly { field: Exclude<TextField, "title">; optional: boolean }[] = [
  { field: "description", optional: false },
  { field: "design", optional: true },
  { field: "acceptance_criteria", optional: true },
  { field: "notes", optional: true },
];

/** A title is one trimmed line; other fields lose trailing whitespace only. */
export function normalizeDraft(field: TextField, draft: string): string {
  return field === "title" ? draft.replace(/\s+/g, " ").trim() : draft.replace(/\s+$/, "");
}

/** Whether a key press in an open edit saves it: Enter saves a title; any field saves on Cmd/Ctrl+Enter or Shift+Enter. Plain Enter in a section is a newline. */
export function isSaveKey(
  field: TextField,
  e: { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey?: boolean },
): boolean {
  if (e.key !== "Enter") return false;
  return e.metaKey || e.ctrlKey || e.shiftKey || field === "title";
}

/** Whether saving `value` over `base` (the value the edit started from) changes anything. An empty title never counts: it is invalid. */
export function isChange(field: TextField, value: string, base: string): boolean {
  if (field === "title" && value === "") return false;
  return value !== base;
}

export type TextMutation = Extract<Mutation, { op: "text" }>;

/** `base` is the value the edit started from, not the current one: that is what lets bd notice a conflict. */
export function textMutation(id: string, field: TextField, value: string, base: string): TextMutation {
  return { op: "text", id, field, value, base };
}

/** A text edit that bd refused because the field changed after the edit started. */
export interface Conflict {
  id: string;
  field: TextField;
  /** What the user tried to save. */
  mine: string;
  /** What bd has now. */
  theirs: string;
}

export const conflictKey = (id: string, field: TextField): string => `${id}:${field}`;

export function conflictFrom(m: Mutation, error: ApiError): Conflict | null {
  if (m.op !== "text" || error.code !== "conflict" || !error.current) return null;
  return { id: m.id, field: m.field, mine: m.value, theirs: error.current[m.field] };
}

/** Re-apply the user's value on top of the latest version (`latest` is the bead as the store has it now). */
export function reapply(c: Conflict, latest: Pick<Bead, TextField> | undefined): TextMutation {
  return { op: "text", id: c.id, field: c.field, value: c.mine, base: latest ? latest[c.field] : c.theirs };
}

/** How the modal presents a failed mutation. */
export type Failure =
  | { kind: "conflict"; conflict: Conflict }
  | { kind: "force"; message: string; label: string; retry: Mutation }
  | { kind: "toast"; message: string };

export function classifyFailure(m: Mutation, error: ApiError): Failure {
  const conflict = conflictFrom(m, error);
  if (conflict) return { kind: "conflict", conflict };
  if (error.code === "claimed" && (m.op === "status" || m.op === "assignee"))
    return { kind: "force", message: error.message, label: "Take over", retry: { ...m, force: true } };
  if (error.code === "blocked" && m.op === "status")
    return { kind: "force", message: error.message, label: "Close anyway", retry: { ...m, force: true } };
  return { kind: "toast", message: `${m.id}: ${error.message}` };
}
