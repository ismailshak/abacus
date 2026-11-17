/**
 * FLIP animation for cards: measure every card before a change, then after
 * the DOM updates animate each one from its old place to its new one. New
 * cards fade in. Does nothing when the user prefers reduced motion.
 */

export type Rects = Map<string, DOMRect>;

const SELECTOR = "[data-flip]";

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function measureCards(root: ParentNode): Rects {
  const out: Rects = new Map();
  for (const el of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    const id = el.dataset["flip"];
    if (id) out.set(id, el.getBoundingClientRect());
  }
  return out;
}

/** A CSS time token ("190ms", "0.2s") in ms. */
export function cssMs(value: string, fallback: number): number {
  const m = /^\s*([\d.]+)\s*(ms|s)\s*$/.exec(value);
  if (!m) return fallback;
  return Number(m[1]) * (m[2] === "s" ? 1000 : 1);
}

export function motionTokens(el: Element): { duration: number; easing: string } {
  const cs = getComputedStyle(el);
  return {
    duration: cssMs(cs.getPropertyValue("--dur-med"), 190),
    easing: cs.getPropertyValue("--ease-out").trim() || "ease-out",
  };
}

/**
 * Animate cards from `before` to where they are now. `override` replaces the
 * starting rect for some cards (a dropped card starts from the drag ghost).
 */
export function playFlip(root: HTMLElement, before: Rects, override?: Rects | null): void {
  if (reducedMotion()) return;
  const { duration, easing } = motionTokens(root);
  for (const el of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    const id = el.dataset["flip"];
    if (!id) continue;
    const from = override?.get(id) ?? before.get(id);
    const to = el.getBoundingClientRect();
    if (!from) {
      if (before.size > 0) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing });
      continue;
    }
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration, easing });
  }
}
