/**
 * The per-browser theme choice: cookie names and the small parse/serialize
 * helpers the server (reading `Cookie`) and the UI (writing document.cookie)
 * share. Pure.
 */
import type { Config } from "./types.ts";

export type Scheme = Config["colorScheme"];

export const THEME_COOKIE = "abacus-theme";
export const SCHEME_COOKIE = "abacus-scheme";
export const SCHEMES: readonly Scheme[] = ["system", "light", "dark"];

/** Themes were once chosen as "default", the built-in's old name. It is still accepted, as `abacus`. */
export const canonicalTheme = (name: string): string => (name === "default" ? "abacus" : name);

/** One year, in seconds. */
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isScheme(v: unknown): v is Scheme {
  return typeof v === "string" && (SCHEMES as readonly string[]).includes(v);
}

/** Parse a `Cookie` header (or document.cookie) into name -> value. Malformed pairs are skipped. */
export function parseCookies(header: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (name === "" || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // not valid percent-encoding: ignore this cookie
    }
  }
  return out;
}

/** A Set-Cookie style string for document.cookie; a null value clears the cookie. */
export function serializeCookie(name: string, value: string | null): string {
  const base = `${name}=${value === null ? "" : encodeURIComponent(value)}; path=/; SameSite=Lax`;
  return value === null ? `${base}; max-age=0` : `${base}; max-age=${COOKIE_MAX_AGE}`;
}

/** The scheme after `current` in system -> light -> dark -> system. */
export function nextScheme(current: Scheme): Scheme {
  return SCHEMES[(SCHEMES.indexOf(current) + 1) % SCHEMES.length] ?? "system";
}

/** How a scheme reads to the user; "system" says which side it resolves to, e.g. "System (dark)". */
export function describeScheme(scheme: Scheme, prefersDark: boolean): string {
  if (scheme === "system") return `System (${prefersDark ? "dark" : "light"})`;
  return scheme === "dark" ? "Dark" : "Light";
}
