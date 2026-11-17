/**
 * The undo window before a destructive send. The change is held client-side
 * for `ms`; undo() cancels it, and when the time runs out (or commitNow() is
 * called) `onCommit` runs exactly once. Pure: time and ticking are injected so
 * it can be tested without timers.
 */

export interface Clock {
  now(): number;
  /** Call `fn` repeatedly every `ms`; returns a function that stops it. */
  every(fn: () => void, ms: number): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  every: (fn, ms) => {
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  },
};

export type UndoState = "pending" | "undone" | "committed";

export class UndoWindow {
  state: UndoState = "pending";
  readonly #deadline: number;
  readonly #stop: () => void;

  constructor(
    readonly ms: number,
    private readonly handlers: {
      onCommit: () => void;
      /** Called on every tick while pending, with the whole seconds left (rounded up). */
      onTick?: (secondsLeft: number) => void;
    },
    private readonly clock: Clock = realClock,
    tickMs = 250,
  ) {
    this.#deadline = clock.now() + ms;
    this.#stop = clock.every(() => this.#tick(), tickMs);
    handlers.onTick?.(this.secondsLeft);
  }

  get msLeft(): number {
    return this.state === "pending" ? Math.max(0, this.#deadline - this.clock.now()) : 0;
  }

  get secondsLeft(): number {
    return Math.ceil(this.msLeft / 1000);
  }

  #tick(): void {
    if (this.state !== "pending") return;
    if (this.clock.now() >= this.#deadline) this.commitNow();
    else this.handlers.onTick?.(this.secondsLeft);
  }

  /** Cancel the held change. Returns false when it was already sent or undone. */
  undo(): boolean {
    if (this.state !== "pending") return false;
    this.state = "undone";
    this.#stop();
    return true;
  }

  /** Send now instead of waiting. Returns false when it was already sent or undone. */
  commitNow(): boolean {
    if (this.state !== "pending") return false;
    this.state = "committed";
    this.#stop();
    this.handlers.onCommit();
    return true;
  }
}
