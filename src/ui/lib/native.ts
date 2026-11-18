/**
 * The desktop app (src-tauri) vs the browser build. Tauri puts its IPC bridge on window before the page's own
 * scripts run, so this is settled at import time.
 */
export const isNative = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Marks <html> with `native` so CSS can make room for the window chrome: the app window has no title bar strip,
 * and its traffic lights float over the top bar. The shell (main.rs) adds and removes `fullscreen` alongside it,
 * since the traffic lights hide in full screen.
 */
export function markNative(): void {
  if (isNative) document.documentElement.classList.add("native");
}
