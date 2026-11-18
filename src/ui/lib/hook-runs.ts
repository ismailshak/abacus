/**
 * Pure list logic for the hook toasts: a success is a short note, a failure
 * stays until dismissed, and a retry's result replaces the run it retried.
 * State and timers live in hooks.svelte.ts.
 */
import type { HookEvent } from "../../shared/types.ts";

export interface HookNote {
  /** The run this note reports (a retry's note takes the retry's id). */
  runId: string;
  hook: string;
  beadId: string;
  ok: boolean;
  /** A success's last stdout line (what the command says it did); empty when it printed nothing or failed. */
  summary: string;
  /** Failure details; empty for a success. */
  code: number;
  timedOut: boolean;
  stderr: string;
  message: string;
  /** A retry has been requested and its result has not arrived. */
  retrying: boolean;
}

export function noteFrom(ev: HookEvent): HookNote {
  const detail = ev.ok ? { code: 0, timedOut: false, stderr: "", message: "" } : ev;
  return {
    runId: ev.runId,
    hook: ev.hook,
    beadId: ev.beadId,
    ok: ev.ok,
    summary: ev.ok ? (ev.summary ?? "") : "",
    code: detail.code,
    timedOut: detail.timedOut,
    stderr: detail.stderr,
    message: detail.message,
    retrying: false,
  };
}

/** Apply a hook event. A retry's result takes the place of the failure it retried; anything else is added last. */
export function applyHookEvent(list: readonly HookNote[], ev: HookEvent): HookNote[] {
  const note = noteFrom(ev);
  const at = ev.retryOf === undefined ? -1 : list.findIndex((n) => n.runId === ev.retryOf);
  if (at < 0) return [...list.filter((n) => n.runId !== note.runId), note];
  return list.map((n, i) => (i === at ? note : n));
}

/** "timed out", "exit code 2" or the message (e.g. the program was not found). */
export function failureSummary(n: Pick<HookNote, "code" | "timedOut" | "message">): string {
  if (n.timedOut) return "timed out";
  return n.code > 0 ? `exit code ${n.code}` : n.message;
}

export const setRetrying = (list: readonly HookNote[], runId: string, retrying: boolean): HookNote[] =>
  list.map((n) => (n.runId === runId ? { ...n, retrying } : n));

export const removeNote = (list: readonly HookNote[], runId: string): HookNote[] =>
  list.filter((n) => n.runId !== runId);
