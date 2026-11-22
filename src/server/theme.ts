/**
 * Theme pipeline: turns a validated theme file into the /theme.css stylesheet.
 * Pure and web-standard (no runtime access); config.ts reads the files and
 * feeds the results in.
 *
 * A theme is a palette (raw values) plus semantic tokens whose values are
 * literals or "$name" palette references. A token the theme leaves out gets
 * its value from TOKEN_DEFAULTS. A token with no entry there gets the built-in
 * default theme's value, with a warning that names it.
 */
import type { Config, Theme, ThemeFont } from "../shared/types.ts";
import { TOKEN_DEFAULTS } from "./token-defaults.ts";

/** URL prefix under which local theme font files are served, as FONT_PREFIX + <theme>/<file>. */
export const FONT_PREFIX = "/theme-fonts/";

/** A font file read from next to a local theme file. */
export interface FontFile {
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
}

/** Everything the server needs to serve a theme. */
export interface ThemeBundle {
  css: string;
  /** Problems with the theme that did not stop startup. Each line is user-facing. */
  warnings: string[];
  /** Font files by file name, served at FONT_PREFIX + <theme>/ + name. */
  fonts: Map<string, FontFile>;
}

type Scheme = Config["colorScheme"];

const FONT_TYPES: Record<string, { mime: string; format: string }> = {
  woff2: { mime: "font/woff2", format: "woff2" },
  woff: { mime: "font/woff", format: "woff" },
  ttf: { mime: "font/ttf", format: "truetype" },
  otf: { mime: "font/otf", format: "opentype" },
};

function extension(file: string): string {
  return file.slice(file.lastIndexOf(".") + 1).toLowerCase();
}

export function fontMime(file: string): string {
  return FONT_TYPES[extension(file)]?.mime ?? "application/octet-stream";
}

/** The `file` names a theme's fonts ask for, in order, without duplicates. */
export function fontFileNames(theme: Pick<Theme, "fonts">): string[] {
  const names = (theme.fonts ?? []).flatMap((f) => (typeof f === "object" && f.file !== undefined ? [f.file] : []));
  return [...new Set(names)];
}

/** "$name" -> palette entry (undefined when unknown); anything else is a literal. */
function resolve(value: string, palette: Readonly<Record<string, string>>): string | undefined {
  return value.startsWith("$") ? palette[value.slice(1)] : value;
}

interface Resolved {
  light: Record<string, string>;
  /** Only the tokens whose dark value differs from the light one; null when the theme has no dark values. */
  dark: Record<string, string> | null;
}

/** Resolve one token map, returning names that did not resolve. */
function resolveAll(
  tokens: Readonly<Record<string, string>>,
  palette: Readonly<Record<string, string>>,
): { values: Record<string, string>; unknown: string[] } {
  const values: Record<string, string> = {};
  const unknown: string[] = [];
  for (const [name, raw] of Object.entries(tokens)) {
    const v = resolve(raw, palette);
    if (v === undefined) unknown.push(`${name} (${raw})`);
    else values[name] = v;
  }
  return { values, unknown };
}

/**
 * Light and dark token values for a theme, with gaps filled from TOKEN_DEFAULTS and then from `fallback`.
 * Exported for tests; most callers want buildTheme.
 */
export function resolveTokens(theme: Theme, fallback: Theme): Resolved & { warnings: string[] } {
  const warnings: string[] = [];
  const label = `theme "${theme.name}"`;
  const mine = resolveAll(theme.tokens, theme.palette);
  const base = resolveAll(fallback.tokens, fallback.palette);
  if (mine.unknown.length > 0) {
    warnings.push(`${label}: unknown palette references, using default values for: ${mine.unknown.join(", ")}`);
  }

  const missing = Object.keys(base.values).filter((k) => !(k in mine.values) && !(k in TOKEN_DEFAULTS));
  if (missing.length > 0) {
    warnings.push(`${label}: missing tokens filled from the default theme: ${missing.join(", ")}`);
  }
  const light = { ...base.values, ...TOKEN_DEFAULTS, ...mine.values };

  if (theme.dark === undefined) {
    warnings.push(`${label}: no "dark" values, so dark mode uses the light tokens`);
    return { light, dark: null, warnings };
  }
  const darkMine = resolveAll(theme.dark, theme.palette);
  if (darkMine.unknown.length > 0) {
    warnings.push(`${label}: unknown palette references in "dark", ignored: ${darkMine.unknown.join(", ")}`);
  }
  // Tokens filled from the default theme bring its dark values with them, so they stay legible in dark mode.
  // TOKEN_DEFAULTS needs no dark values, because var() picks up the dark values of the tokens it refers to.
  const darkBase = fallback.dark ? resolveAll(fallback.dark, fallback.palette).values : {};
  const filledDark = Object.fromEntries(
    Object.entries(darkBase).filter(([k]) => !(k in mine.values) && !(k in TOKEN_DEFAULTS)),
  );
  const merged = { ...light, ...filledDark, ...darkMine.values };
  const dark = Object.fromEntries(Object.entries(merged).filter(([k, v]) => light[k] !== v));
  return { light, dark, warnings };
}

const cssString = (s: string): string => `"${s.replace(/["\\]/g, "\\$&")}"`;

/** Declarations for a token map. `color-scheme` is a real property, everything else a custom property. */
function declarations(tokens: Readonly<Record<string, string>>): string {
  return Object.entries(tokens)
    .map(([k, v]) => (k === "color-scheme" ? `  color-scheme: ${v};` : `  --${k}: ${v};`))
    .join("\n");
}

function fontCss(
  font: ThemeFont,
  localFonts: ReadonlySet<string> | null,
  label: string,
  themeId: string,
): { css: string } | { warning: string } {
  const where = `${label}: font "${font.family}"`;
  if ((font.file === undefined) === (font.src === undefined)) {
    return { warning: `${where} needs exactly one of "file" or "src"; skipped` };
  }
  let src: string;
  if (font.file !== undefined) {
    if (localFonts === null) return { warning: `${where} uses "file", which only local themes support; skipped` };
    if (!localFonts.has(font.file)) {
      return { warning: `${where}: file ${font.file} not found next to the theme file; the fallback fonts apply` };
    }
    const format = FONT_TYPES[extension(font.file)]?.format;
    src = `url(${cssString(`${FONT_PREFIX}${themeId}/${font.file}`)})${format ? ` format(${cssString(format)})` : ""}`;
  } else {
    src = `url(${cssString(font.src ?? "")})`;
  }
  const lines = [
    `  font-family: ${cssString(font.family)};`,
    `  src: ${src};`,
    ...(font.weight !== undefined ? [`  font-weight: ${font.weight};`] : []),
    ...(font.style !== undefined ? [`  font-style: ${font.style};`] : []),
    `  font-display: ${font.display ?? "swap"};`,
  ];
  return { css: `@font-face {\n${lines.join("\n")}\n}` };
}

/**
 * The stylesheet for a theme: font imports and faces, light tokens on :root,
 * and dark values per `scheme` ("system" follows the OS with a media query).
 * `localFonts` are the font files found next to the theme (null for a
 * built-in theme, which has no directory). `themeId` is the theme's file
 * name (not its display name), which keys its font URLs.
 */
export function buildTheme(
  theme: Theme,
  fallback: Theme,
  scheme: Scheme,
  localFonts: ReadonlySet<string> | null,
  themeId: string,
): { css: string; warnings: string[] } {
  const { light, dark, warnings } = resolveTokens(theme, fallback);
  const label = `theme "${theme.name}"`;

  const imports: string[] = [];
  const faces: string[] = [];
  for (const font of theme.fonts ?? []) {
    if (typeof font === "string") {
      imports.push(`@import url(${cssString(font)});`);
      continue;
    }
    const out = fontCss(font, localFonts, label, themeId);
    if ("css" in out) faces.push(out.css);
    else warnings.push(out.warning);
  }

  const blocks = [...imports, ...faces];
  const useDark = dark !== null && Object.keys(dark).length > 0;
  if (scheme === "dark" && useDark) {
    blocks.push(`:root {\n${declarations({ ...light, ...dark })}\n}`);
  } else {
    blocks.push(`:root {\n${declarations(light)}\n}`);
    if (scheme === "system" && useDark) {
      blocks.push(
        `@media (prefers-color-scheme: dark) {\n  :root {\n${declarations(dark).replace(/^/gm, "  ")}\n  }\n}`,
      );
    }
  }
  return { css: `${blocks.join("\n\n")}\n`, warnings };
}
