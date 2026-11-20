/**
 * This browser's theme choice. The server renders /theme.css from, in order,
 * ?theme= and ?scheme=, the `abacus-theme` and `abacus-scheme` cookies, then
 * the config defaults. Here the choice is kept in those cookies (null = use
 * the config default; choosing the default clears the cookie) and the page's
 * stylesheet link is swapped without a flash.
 */
import {
  canonicalTheme,
  describeScheme,
  isScheme,
  nextScheme,
  parseCookies,
  SCHEME_COOKIE,
  serializeCookie,
  THEME_COOKIE,
  type Scheme,
} from "../../shared/theme-choice.ts";
import type { ThemesResponse } from "../../shared/types.ts";
import { refreshEpicColors } from "./epic.svelte.ts";
import { showToast } from "./toasts.svelte.ts";

export const themeChoice = $state<{
  /** This browser's own choice; null follows the config default. */
  theme: string | null;
  scheme: Scheme | null;
  themes: ThemesResponse["themes"];
  defaultTheme: string;
  defaultScheme: Scheme;
  /** The theme popover is open. */
  menuOpen: boolean;
}>({ theme: null, scheme: null, themes: [], defaultTheme: "abacus", defaultScheme: "system", menuOpen: false });

const LINK_ID = "theme-css";

/** The stylesheet URL for a choice; parameters for null parts are left out so the server falls back to cookie and config. */
export function themeHref(theme: string | null, scheme: Scheme | null): string {
  const parts = [
    ...(theme !== null ? [`theme=${encodeURIComponent(theme)}`] : []),
    ...(scheme !== null ? [`scheme=${encodeURIComponent(scheme)}`] : []),
  ];
  return parts.length > 0 ? `/theme.css?${parts.join("&")}` : "/theme.css";
}

export const effectiveTheme = (): string => themeChoice.theme ?? themeChoice.defaultTheme;
export const effectiveScheme = (): Scheme => themeChoice.scheme ?? themeChoice.defaultScheme;

/** Read the cookies, then the available themes. Safe to call more than once. */
export async function initThemeChoice(): Promise<void> {
  const cookies = parseCookies(document.cookie);
  const cookieTheme = cookies[THEME_COOKIE];
  themeChoice.theme = cookieTheme === undefined ? null : canonicalTheme(cookieTheme);
  const scheme = cookies[SCHEME_COOKIE];
  themeChoice.scheme = isScheme(scheme) ? scheme : null;
  try {
    const res = await fetch("/api/themes");
    if (!res.ok) return;
    const body = (await res.json()) as ThemesResponse;
    themeChoice.themes = body.themes;
    themeChoice.defaultTheme = body.defaultTheme;
    themeChoice.defaultScheme = body.defaultScheme;
    // A cookie naming a theme that no longer exists: the server already ignores it, so drop it here too.
    if (themeChoice.theme !== null && !body.themes.some((t) => t.name === themeChoice.theme)) {
      document.cookie = serializeCookie(THEME_COOKIE, null);
      themeChoice.theme = null;
    }
  } catch {
    // offline or server restarting: the switcher just lists nothing
  }
}

let swaps = 0;

/** Load the new stylesheet beside the old one and drop the old one once it applies, so nothing flashes. */
function swapStylesheet(href: string): void {
  const mine = ++swaps;
  const next = document.createElement("link");
  next.rel = "stylesheet";
  next.href = href;
  next.addEventListener("load", () => {
    if (mine !== swaps) return next.remove();
    document.getElementById(LINK_ID)?.remove();
    next.id = LINK_ID;
    refreshEpicColors();
  });
  next.addEventListener("error", () => next.remove());
  (document.getElementById(LINK_ID) ?? document.head.lastElementChild)?.after(next);
}

function apply(): void {
  // Explicit values, so the URL differs from the page's first, parameterless one and is never served from its cache entry.
  swapStylesheet(themeHref(effectiveTheme(), effectiveScheme()));
}

/**
 * The config's theme or scheme changed (saved in the settings dialog, here or in another window). The page
 * follows it where this browser has no choice of its own.
 */
export function setThemeDefaults(theme: string, scheme: Scheme): void {
  const before = themeHref(effectiveTheme(), effectiveScheme());
  themeChoice.defaultTheme = canonicalTheme(theme);
  themeChoice.defaultScheme = scheme;
  if (themeHref(effectiveTheme(), effectiveScheme()) !== before) apply();
}

/** Choose a theme; the config default clears the choice. */
export function setTheme(name: string): void {
  const choice = name === themeChoice.defaultTheme ? null : name;
  if (choice === themeChoice.theme) return;
  themeChoice.theme = choice;
  document.cookie = serializeCookie(THEME_COOKIE, choice);
  apply();
}

/** Drop this browser's own choice (the theme, the scheme, or both) so the page follows the config's. A no-op when nothing is set. */
export function clearBrowserChoice(part: "theme" | "scheme" | "all" = "all"): void {
  const theme = part !== "scheme" && themeChoice.theme !== null;
  const scheme = part !== "theme" && themeChoice.scheme !== null;
  if (theme) {
    themeChoice.theme = null;
    document.cookie = serializeCookie(THEME_COOKIE, null);
  }
  if (scheme) {
    themeChoice.scheme = null;
    document.cookie = serializeCookie(SCHEME_COOKIE, null);
  }
  if (theme || scheme) apply();
}

/** The display name of a theme (its `label`), falling back to the file name. */
export const themeLabel = (name: string): string => themeChoice.themes.find((t) => t.name === name)?.label ?? name;

/** Choose a colour scheme; the config default clears the choice. */
export function setScheme(scheme: Scheme): void {
  const choice = scheme === themeChoice.defaultScheme ? null : scheme;
  if (choice === themeChoice.scheme) return;
  themeChoice.scheme = choice;
  document.cookie = serializeCookie(SCHEME_COOKIE, choice);
  apply();
}

/** Step to the next scheme and say which one is now in effect (System alone would not show which side it picked). */
export function cycleScheme(): void {
  const next = nextScheme(effectiveScheme());
  setScheme(next);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  showToast(`Colour scheme: ${describeScheme(next, prefersDark)}`, { ms: 1600 });
}
