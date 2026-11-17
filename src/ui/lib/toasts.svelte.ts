/**
 * One unobtrusive toast at a time, optionally with an action (Undo, Retry).
 * Toasts.svelte renders it.
 */

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "error";
  action?: ToastAction;
  /** Length of the countdown the toast's drain bar shows, in ms; the bar is omitted when unset. */
  drainMs?: number;
}

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export const toasts = $state<{ current: Toast | null }>({ current: null });

export function showToast(
  message: string,
  opts: { tone?: Toast["tone"]; action?: ToastAction; ms?: number; drainMs?: number } = {},
): number {
  clearTimeout(timer);
  const toast: Toast = {
    id: ++seq,
    message,
    tone: opts.tone ?? "info",
    ...(opts.action ? { action: opts.action } : {}),
    ...(opts.drainMs ? { drainMs: opts.drainMs } : {}),
  };
  toasts.current = toast;
  const ms = opts.ms ?? (opts.action || toast.tone === "error" ? 6000 : 2600);
  timer = setTimeout(() => dismissToast(toast.id), ms);
  return toast.id;
}

/** Change the text of the toast with this id in place (a countdown); does nothing once it is gone. */
export function updateToast(id: number, message: string): void {
  if (toasts.current?.id === id) toasts.current.message = message;
}

export function dismissToast(id?: number): void {
  if (id === undefined || toasts.current?.id === id) {
    clearTimeout(timer);
    toasts.current = null;
  }
}
