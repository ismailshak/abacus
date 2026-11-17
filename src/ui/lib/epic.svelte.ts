/**
 * Reactive epic tag colours. Reads --epic-saturation, --epic-lightness and the
 * two --epic-text-* colours from the page (set by /theme.css, so they already
 * follow light/dark), and recomputes when the OS colour scheme flips or the
 * theme is switched (refreshEpicColors).
 */
import { epicColor, parseColor, type EpicColor, type EpicParams, type RGB } from "./theme.ts";

const FALLBACK: EpicParams = { s: 60, l: 65, dark: [20, 20, 23], light: [255, 255, 255] };

/** Bumped when the colours must be recomputed; reading it inside a $derived makes that derived follow. */
let epoch = $state(0);
let params: EpicParams | null = null;
/** A plain cache, not reactive: `epoch` is what makes readers re-run. */
let cache: Record<string, EpicColor> = {};

function readParams(): EpicParams {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  const probe = document.createElement("span");
  root.appendChild(probe);
  /** Any CSS colour, resolved by the browser to rgb(). */
  const rgbOf = (name: string, fallback: RGB): RGB => {
    const value = style.getPropertyValue(name).trim();
    if (value === "") return fallback;
    probe.style.color = value;
    return parseColor(getComputedStyle(probe).color) ?? fallback;
  };
  const num = (name: string, fallback: number): number => parseFloat(style.getPropertyValue(name)) || fallback;
  const out: EpicParams = {
    s: num("--epic-saturation", FALLBACK.s),
    l: num("--epic-lightness", FALLBACK.l),
    dark: rgbOf("--epic-text-dark", FALLBACK.dark),
    light: rgbOf("--epic-text-light", FALLBACK.light),
  };
  probe.remove();
  return out;
}

/** Re-read the theme's epic tokens and recompute every colour. Call after the stylesheet or the colour scheme changes. */
export function refreshEpicColors(): void {
  params = null;
  cache = {};
  epoch++;
}

if (typeof matchMedia === "function") {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", refreshEpicColors);
}

/** An epic's name without a leading tracker key ("[ABC-12] ") is what gets hashed, so renaming the key keeps the colour. */
export function epicStyle(name: string): string {
  void epoch;
  const key = name.toLowerCase();
  let c = cache[key];
  if (!c) {
    params ??= readParams();
    c = epicColor(key, params);
    cache[key] = c;
  }
  return `--epic-bg:${c.bg};--epic-fg:var(--epic-text-${c.text})`;
}
