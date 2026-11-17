/**
 * Graph navigation without the DOM: hjkl focus moves between laid-out nodes,
 * and the pan/zoom transform (screen = world * k + (x, y)).
 */
import type { Rect } from "./layout.ts";

export type Dir = "left" | "right" | "up" | "down";

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/**
 * The node to move to from `from` in direction `dir`, or null. Left and right
 * stay in the row when they can (the vertical offset costs three times the
 * horizontal distance); up and down go to the nearest row first, then the
 * closest node in it.
 */
export function moveFocus(from: string, dir: Dir, nodes: ReadonlyMap<string, Rect>): string | null {
  const r = nodes.get(from);
  if (!r) return null;
  const c = centre(r);
  let best: string | null = null;
  let bestScore = Infinity;
  for (const [id, o] of nodes) {
    if (id === from) continue;
    const p = centre(o);
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    let score: number;
    if (dir === "left" || dir === "right") {
      const along = dir === "right" ? dx : -dx;
      if (along <= 1) continue;
      score = along + 3 * Math.abs(dy);
    } else {
      const along = dir === "down" ? dy : -dy;
      if (along < r.h / 2) continue;
      score = 3 * along + Math.abs(dx);
    }
    if (score < bestScore || (score === bestScore && best !== null && id < best)) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

export interface View {
  x: number;
  y: number;
  k: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 2;
const clampK = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** Fit a `w` x `h` graph inside the viewport in both directions, centred, never zoomed past 1. */
export function fitView(w: number, h: number, vw: number, vh: number, pad = 24): View {
  const k = clampK(Math.min(1, (vw - 2 * pad) / w, (vh - 2 * pad) / h));
  return { k, x: (vw - w * k) / 2, y: (vh - h * k) / 2 };
}

/** Zoom by `factor` keeping the screen point (px, py) still. */
export function zoomAt(v: View, factor: number, px: number, py: number): View {
  const k = clampK(v.k * factor);
  const f = k / v.k;
  return { k, x: px - (px - v.x) * f, y: py - (py - v.y) * f };
}

/** The smallest pan that brings `r` fully on screen with `margin` to spare (centred when it can't fit). */
export function reveal(v: View, r: Rect, vw: number, vh: number, margin = 48): View {
  const axis = (pos: number, size: number, offset: number, view: number) => {
    const lo = pos * v.k + offset;
    const hi = (pos + size) * v.k + offset;
    if (hi - lo > view - 2 * margin) return offset + (view / 2 - (lo + hi) / 2);
    if (lo < margin) return offset + (margin - lo);
    if (hi > view - margin) return offset - (hi - (view - margin));
    return offset;
  };
  return { k: v.k, x: axis(r.x, r.w, v.x, vw), y: axis(r.y, r.h, v.y, vh) };
}

export type WheelIntent = "zoom" | "pan";

/** The parts of a WheelEvent wheelIntent reads. `wheelDeltaY` is the legacy field Chromium and WebKit still send. */
export interface WheelSample {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  wheelDeltaY?: number;
}

/** Events closer together than this belong to one gesture and keep its intent. */
export const WHEEL_GESTURE_MS = 200;

/**
 * Whether a wheel event zooms or pans: a mouse wheel and a pinch (which browsers
 * send as a wheel with ctrlKey) zoom; a trackpad's two-finger scroll pans. There
 * is no direct "this is a trackpad" signal, so, in order:
 *   - ctrlKey: a pinch (or Ctrl+wheel), zoom;
 *   - within a gesture (`last` under WHEEL_GESTURE_MS ago): keep its intent, so one
 *     odd event in a two-finger scroll does not flip it to a zoom;
 *   - line or page deltas: a notched wheel, zoom;
 *   - any sideways movement: a trackpad (or Shift+wheel), pan;
 *   - with `wheelDeltaY`: a wheel notch is a multiple of 120, anything else pans;
 *   - otherwise (Firefox in pixel mode): whole, large steps zoom, small ones pan.
 */
export function wheelIntent(
  e: WheelSample,
  last: { intent: WheelIntent; at: number } | null,
  now: number,
): WheelIntent {
  if (e.ctrlKey) return "zoom";
  if (last && now - last.at < WHEEL_GESTURE_MS) return last.intent;
  if (e.deltaMode !== 0) return "zoom";
  if (e.deltaX !== 0) return "pan";
  if (e.wheelDeltaY) return e.wheelDeltaY % 120 === 0 ? "zoom" : "pan";
  return Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50 ? "zoom" : "pan";
}
