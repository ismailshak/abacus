/**
 * Epic tag colours. The theme itself arrives as /theme.css (served by the
 * server, linked from index.html); this file only does the arithmetic that CSS
 * cannot: hash an epic name to a hue, then pick dark or light text by WCAG
 * contrast. Pure; the DOM-reading wrapper is epic.svelte.ts.
 */

export type RGB = readonly [number, number, number];

/** What the theme says about epic colours (--epic-saturation and friends), resolved to numbers. */
export interface EpicParams {
  /** Saturation, percent. */
  s: number;
  /** Lightness, percent. */
  l: number;
  /** The theme's dark and light text colours, as RGB, for the contrast check. */
  dark: RGB;
  light: RGB;
}

export interface EpicColor {
  /** Background as #rrggbb. */
  bg: string;
  /** Which of the theme's two text colours wins on this background. */
  text: "dark" | "light";
  /** The winning contrast ratio (WCAG 2). */
  ratio: number;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 32-bit FNV-1a. */
export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** HSL (h in degrees, s and l in percent) to 0..255 RGB. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const lig = l / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return Math.round((lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return [f(0), f(8), f(4)];
}

export function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG 2 relative luminance. */
export function luminance([r, g, b]: RGB): number {
  const c = [r, g, b].map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrastRatio(a: RGB, b: RGB): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * The colour of an epic's tag. The hue comes from the name; the theme's
 * saturation and lightness are nudged by up to +-5 points so neighbours that
 * land on similar hues still differ. Text is whichever of the theme's two text
 * colours contrasts more (ties go to dark).
 */
export function epicColor(name: string, params: EpicParams): EpicColor {
  const h = fnv1a(name.toLowerCase());
  const s = clamp(params.s + ((h >>> 9) % 11) - 5, 0, 100);
  const l = clamp(params.l + ((h >>> 17) % 11) - 5, 0, 100);
  const rgb = hslToRgb(h % 360, s, l);
  const dark = contrastRatio(rgb, params.dark);
  const light = contrastRatio(rgb, params.light);
  return dark >= light
    ? { bg: toHex(rgb), text: "dark", ratio: dark }
    : { bg: toHex(rgb), text: "light", ratio: light };
}

/** Parse "#rgb", "#rrggbb" or "rgb(r, g, b)" / "rgba(...)"; null when it is none of those. */
export function parseColor(css: string): RGB | null {
  const v = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as unknown as RGB;
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(v);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])] as unknown as RGB;
  return null;
}
