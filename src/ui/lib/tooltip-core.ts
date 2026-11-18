/**
 * The logic of the shared tooltip, with no DOM: when it shows (delay, warm window), where it goes
 * (placement with flip and shift) and what dismisses it. tooltip.svelte.ts wires it to elements and
 * the window; Tooltip.svelte draws it. Unit tested in test/ui-tooltip.test.ts.
 */

export type Placement = "top" | "bottom" | "left" | "right";

/** How long the pointer must rest on a target before its tooltip appears. The one number to tune. */
export const TOOLTIP_DELAY_MS = 200;
/** After a tooltip hides, a target entered within this long shows its tooltip at once (moving along a row of buttons). */
export const TOOLTIP_WARM_MS = 400;

export interface TipSpec {
  text: string;
  placement: Placement;
  /** A keys.ts command; the layer draws its key caps after the content. Not part of `text`. */
  command?: string;
  /** Visual-only rich content the layer renders instead of `text` (a Svelte snippet in the app). Opaque here: only compared by identity. */
  content?: unknown;
}

export interface Shown<T> {
  target: T;
  spec: TipSpec;
}

export interface Timers {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/**
 * Show/hide state for one tooltip at a time. `T` is whatever identifies a target (an element in the
 * app, a string in tests). Every change goes through `onChange`.
 */
export class TooltipController<T> {
  #shown: Shown<T> | null = null;
  #pending: { target: T; handle: unknown } | null = null;
  #hiddenAt: number | null = null;

  constructor(
    private readonly onChange: (shown: Shown<T> | null) => void,
    private readonly timers: Timers = realTimers,
    private readonly delayMs = TOOLTIP_DELAY_MS,
    private readonly warmMs = TOOLTIP_WARM_MS,
  ) {}

  get shown(): Shown<T> | null {
    return this.#shown;
  }

  /** The pointer reached a target: show after the delay, or at once while one is open or just closed. */
  enter(target: T, spec: TipSpec): void {
    if (this.#shown?.target === target) {
      this.#set({ target, spec });
      return;
    }
    if (this.#pending?.target === target) return;
    this.#cancelPending();
    const warm = this.#shown !== null || (this.#hiddenAt !== null && this.timers.now() - this.#hiddenAt < this.warmMs);
    if (warm) {
      this.#set({ target, spec });
      return;
    }
    const handle = this.timers.setTimeout(() => {
      this.#pending = null;
      this.#set({ target, spec });
    }, this.delayMs);
    this.#pending = { target, handle };
  }

  /** The pointer or focus left a target (or it was pressed): hide its tooltip, or stop it from appearing. */
  leave(target: T): void {
    if (this.#pending?.target === target) this.#cancelPending();
    if (this.#shown?.target === target) this.#hide(true);
  }

  /** Show now with no delay (Shift+K), replacing whatever is showing. */
  show(target: T, spec: TipSpec): void {
    this.#cancelPending();
    this.#set({ target, spec });
  }

  /** The target's text, placement, command or content changed: refresh a tooltip that is up, or drop it when the text went away. */
  update(target: T, spec: TipSpec | null): void {
    if (this.#shown?.target === target) {
      if (spec) this.#set({ target, spec });
      else this.#hide(false);
    }
    if (this.#pending?.target === target) {
      this.#cancelPending();
      if (spec) this.enter(target, spec);
    }
  }

  /** The target left the page. */
  removed(target: T): void {
    this.leave(target);
  }

  /** Scrolling: the anchor moved under the tooltip, so drop it and forget the warm window. */
  scrolled(): void {
    this.#cancelPending();
    this.#hide(false);
  }

  /** Focus moved to `to`: anything not about that target goes away. */
  focusMoved(to: T | null): void {
    if (this.#pending && this.#pending.target !== to) this.#cancelPending();
    if (this.#shown && this.#shown.target !== to) this.#hide(false);
  }

  /** Escape. True when a tooltip was showing and the key is spent on it (the caller stops the event). */
  escape(): boolean {
    this.#cancelPending();
    if (!this.#shown) return false;
    this.#hide(false);
    return true;
  }

  /** Drop everything (window blur, tab hidden). */
  hide(): void {
    this.#cancelPending();
    this.#hide(false);
  }

  #set(next: Shown<T>): void {
    const cur = this.#shown;
    this.#shown = next;
    this.#hiddenAt = null;
    if (
      cur &&
      cur.target === next.target &&
      cur.spec.text === next.spec.text &&
      cur.spec.placement === next.spec.placement &&
      cur.spec.command === next.spec.command &&
      cur.spec.content === next.spec.content
    )
      return;
    this.onChange(next);
  }

  #hide(warm: boolean): void {
    if (!this.#shown) return;
    this.#shown = null;
    this.#hiddenAt = warm ? this.timers.now() : null;
    this.onChange(null);
  }

  #cancelPending(): void {
    if (this.#pending) this.timers.clearTimeout(this.#pending.handle);
    this.#pending = null;
  }
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Position {
  x: number;
  y: number;
  /** The side it ended up on (differs from the one asked for after a flip). */
  placement: Placement;
}

const OPPOSITE: Record<Placement, Placement> = { top: "bottom", bottom: "top", left: "right", right: "left" };
const ACROSS: Record<Placement, Placement[]> = {
  top: ["right", "left"],
  bottom: ["right", "left"],
  left: ["bottom", "top"],
  right: ["bottom", "top"],
};

/**
 * Where to put a tip of `tip` size next to `anchor` inside `viewport`. Tries the asked side, then the
 * opposite, then the other two; when none fits it takes the one with most room. Then shifts along the
 * cross axis so the tip stays `margin` inside the viewport (and is clamped on the main axis too).
 * `gap` is the space between anchor and tip.
 */
export function computePosition(
  anchor: Box,
  tip: Size,
  viewport: Size,
  placement: Placement,
  gap = 8,
  margin = 8,
): Position {
  const room = (side: Placement): number => {
    switch (side) {
      case "top":
        return anchor.top - gap - margin - tip.height;
      case "bottom":
        return viewport.height - margin - (anchor.bottom + gap) - tip.height;
      case "left":
        return anchor.left - gap - margin - tip.width;
      case "right":
        return viewport.width - margin - (anchor.right + gap) - tip.width;
    }
  };
  const order = [placement, OPPOSITE[placement], ...ACROSS[placement]];
  const side =
    order.find((s) => room(s) >= 0) ?? order.reduce((best, s) => (room(s) > room(best) ? s : best), placement);

  const clamp = (v: number, size: number, max: number): number => Math.max(margin, Math.min(v, max - margin - size));
  const cx = (anchor.left + anchor.right) / 2 - tip.width / 2;
  const cy = (anchor.top + anchor.bottom) / 2 - tip.height / 2;
  let x: number;
  let y: number;
  switch (side) {
    case "top":
      x = cx;
      y = anchor.top - gap - tip.height;
      break;
    case "bottom":
      x = cx;
      y = anchor.bottom + gap;
      break;
    case "left":
      x = anchor.left - gap - tip.width;
      y = cy;
      break;
    case "right":
      x = anchor.right + gap;
      y = cy;
      break;
  }
  return { x: clamp(x, tip.width, viewport.width), y: clamp(y, tip.height, viewport.height), placement: side };
}
