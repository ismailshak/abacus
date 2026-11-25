import { isNative } from "./native.ts";

/** Only web links leave the app; mailto:, file: and the rest are never handed to the OS. */
export function isWebUrl(url: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(url);
}

/**
 * What a link's hover popover shows: the full URL, with the scheme dropped from `mailto:` so it reads as
 * the address. Null when the popover would add nothing: no href, or the link text already is it.
 */
export function linkTipText(href: string | null, text: string): string | null {
  if (!href) return null;
  const shown = href.replace(/^mailto:/i, "");
  const label = text.trim();
  return label === href || label === shown ? null : shown;
}

/** The click facts `shouldIntercept` needs, so the decision is testable without a DOM. */
export interface ClickInfo {
  href: string | null;
  target: string | null;
  button: number;
  defaultPrevented: boolean;
  /** The anchor's absolute URL origin vs the page's. */
  sameOrigin: boolean;
}

/** In the app, a web link to another origin (or any `_blank` web link) opens in the default browser. Modified clicks too: the app has no tabs to open them in. */
export function shouldIntercept(c: ClickInfo): boolean {
  if (c.defaultPrevented || c.button !== 0) return false;
  if (!c.href || !isWebUrl(c.href)) return false;
  return c.target === "_blank" || !c.sameOrigin;
}

/** Opens a web link in the default browser: the opener plugin in the desktop app, a new tab in the browser build. */
export function openExternal(url: string): void {
  if (!isWebUrl(url)) return;
  if (!isNative) {
    window.open(url, "_blank", "noopener");
    return;
  }
  void import("@tauri-apps/plugin-opener")
    .then(({ openUrl }) => openUrl(url))
    .catch((e) => console.error("openUrl failed", e));
}

/**
 * One delegated listener for every anchor, including rendered markdown. A no-op in the browser build.
 *
 * Capture phase on window, and the event stops here: tauri-plugin-shell (registered for the sidecar) injects a
 * <body> click listener that claims every `_blank` web link for `plugin:shell|open`, which the capabilities don't
 * grant, so it failed silently and its preventDefault made this listener bail. Running first keeps it out, and
 * the opener plugin's own window listener too, so a link opens once.
 */
export function installExternalLinks(): void {
  if (!isNative) return;
  window.addEventListener(
    "click",
    (e) => {
      const a = e.target instanceof Element ? e.target.closest("a") : null;
      if (!a) return;
      const href = a.href || null;
      const intercept = shouldIntercept({
        href,
        target: a.getAttribute("target"),
        button: e.button,
        defaultPrevented: e.defaultPrevented,
        sameOrigin: href ? new URL(href).origin === location.origin : true,
      });
      if (!intercept || !href) return;
      e.preventDefault();
      e.stopPropagation();
      openExternal(href);
    },
    true,
  );
}
