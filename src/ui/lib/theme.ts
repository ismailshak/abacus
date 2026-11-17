/**
 * Minimal client-side theme application: turns the theme from /api/config into
 * CSS custom properties. Stand-in until the server serves /theme.css (w-ao8.5
 * owns the real pipeline and may replace this file).
 */
import type { Config, Theme } from "../../shared/types.ts";

function resolve(value: string, palette: Readonly<Record<string, string>>): string {
  return value.startsWith("$") ? (palette[value.slice(1)] ?? value) : value;
}

function block(
  selector: string,
  tokens: Readonly<Record<string, string>>,
  palette: Readonly<Record<string, string>>,
): string {
  const lines = Object.entries(tokens).map(([k, v]) =>
    k === "color-scheme" ? `  color-scheme: ${resolve(v, palette)};` : `  --${k}: ${resolve(v, palette)};`,
  );
  return `${selector} {\n${lines.join("\n")}\n}`;
}

const cssString = (s: string): string => `"${s.replace(/["\\]/g, "\\$&")}"`;

function fontRule(font: string | Record<string, unknown>): string {
  if (typeof font === "string") return `@import url(${cssString(font)});`;
  const decls = Object.entries(font)
    .filter(([, v]) => typeof v === "string" || typeof v === "number")
    .map(([k, v]) => `  ${k}: ${String(v)};`);
  return `@font-face {\n${decls.join("\n")}\n}`;
}

/** CSS for a theme: light tokens on :root, dark tokens per colorScheme ("system" uses a media query). */
export function themeCss(theme: Theme, scheme: Config["colorScheme"]): string {
  const { palette, tokens, dark } = theme;
  const parts = (theme.fonts ?? []).map(fontRule);
  if (scheme === "dark" && dark) {
    parts.push(block(":root", { ...tokens, ...dark }, palette));
  } else {
    parts.push(block(":root", tokens, palette));
    if (scheme === "system" && dark) {
      parts.push(`@media (prefers-color-scheme: dark) {\n${block(":root", dark, palette)}\n}`);
    }
  }
  return parts.join("\n\n");
}

/** Inject (or replace) the theme stylesheet in <head>. */
export function applyTheme(theme: Theme, scheme: Config["colorScheme"]): void {
  let el = document.getElementById("abacus-theme");
  if (!el) {
    el = document.createElement("style");
    el.id = "abacus-theme";
    document.head.prepend(el);
  }
  el.textContent = themeCss(theme, scheme);
}
