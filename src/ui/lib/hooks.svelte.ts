/**
 * Hook results shown to the user (HookToasts.svelte). A success is a short
 * note that goes away by itself; a failure stays until dismissed, with Retry.
 * Not the single-slot toast (toasts.svelte.ts): that one is replaced by the
 * next toast, which would hide a failure behind e.g. an Undo.
 */
import type { HookEvent } from "../../shared/types.ts";
import { applyHookEvent, removeNote, setRetrying, type HookNote } from "./hook-runs.ts";

const OK_MS = 3000;
/** A success that says what it did stays a little longer, so the line can be read. */
const OK_SUMMARY_MS = 5000;

export const hookRuns = $state<{ list: HookNote[] }>({ list: [] });

export function dismissHook(runId: string): void {
  hookRuns.list = removeNote(hookRuns.list, runId);
}

export function reportHook(ev: HookEvent): void {
  hookRuns.list = applyHookEvent(hookRuns.list, ev);
  if (ev.ok) setTimeout(() => dismissHook(ev.runId), ev.summary ? OK_SUMMARY_MS : OK_MS);
}

/** Ask the server to re-run a failed hook; its result arrives as a hook event that replaces this note. */
export async function retryHook(runId: string): Promise<void> {
  hookRuns.list = setRetrying(hookRuns.list, runId, true);
  let problem: string | null = null;
  try {
    const res = await fetch(`/api/hooks/${encodeURIComponent(runId)}/retry`, { method: "POST" });
    if (!res.ok) problem = `Retry refused (HTTP ${res.status})`;
  } catch {
    problem = "Could not reach the abacus server";
  }
  if (problem === null) return;
  hookRuns.list = setRetrying(hookRuns.list, runId, false).map((n) =>
    n.runId === runId ? { ...n, message: problem } : n,
  );
}
