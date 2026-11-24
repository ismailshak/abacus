/**
 * Roving focus for a view whose stops are its rows, cards or nodes: one logical focus key, kept on a
 * shown stop as the stops change, with DOM focus following it. Board, EpicTree and GraphOverlay each
 * make one while they are mounted (it owns two effects, so make it during component init). The
 * decisions are plain functions in lib/roving-focus.ts.
 */
import { tick, untrack } from "svelte";
import { settle, shouldSync, type FocusRule } from "./roving-focus.ts";

export interface RovingFocusOptions<P> {
  /**
   * Where the key lives when something else reads it too (ui.focusId, graph.focus). Without these the
   * helper keeps the key itself.
   */
  get?: () => string | null;
  set?: (key: string | null) => void;
  /** The rule for the current stops. Read reactively: the key settles again whenever the stops change. */
  rule: () => FocusRule<P>;
  /** The element holding the stops. */
  root: () => HTMLElement | undefined;
  /** The selector for a stop's element under the root. Default: `[data-id="<key>"]`. */
  selector?: (key: string) => string;
  /** A dialog or a drag holds focus. Read reactively: DOM focus catches up when it lets go. */
  paused?: () => boolean;
  /**
   * Whether DOM focus follows the key without being asked, given where DOM focus is now: nowhere
   * (`idle`, the body has it) or inside the root.
   */
  follows: (at: { idle: boolean; inside: boolean }) => boolean;
  /** Other state whose change should sync DOM focus again. Read reactively. */
  watch?: () => unknown;
  /**
   * When DOM focus catches up after a change: after Svelte's next tick (default), or a frame later, so a
   * closing dialog has handed focus back to its opener first.
   */
  timing?: "tick" | "frame";
  /** Scroll a stop into view when DOM focus moves to it, and on focus() and refocus() even while paused. */
  scroll?: boolean;
  /** With no stop to focus, focus the root itself, so an empty view still takes the keys. */
  rootWhenEmpty?: boolean;
}

export class RovingFocus<P = true> {
  readonly #o: RovingFocusOptions<P>;
  #own = $state<string | null>(null);
  /** Where the key was last seen on a shown stop, for the rule's fallback once it goes. */
  #last: P | null = null;

  constructor(options: RovingFocusOptions<P>) {
    this.#o = options;

    $effect(() => {
      const key = this.key;
      const s = settle(key, this.#last, options.rule());
      this.#last = s.last;
      if (s.key !== key) untrack(() => (this.key = s.key));
    });

    $effect(() => {
      void [this.key, options.paused?.(), options.watch?.()];
      if (options.timing === "frame") {
        const frame = requestAnimationFrame(() => this.sync());
        return () => cancelAnimationFrame(frame);
      }
      void tick().then(() => this.sync());
    });
  }

  /** The logical focus: the key of a shown stop, or null. */
  get key(): string | null {
    return this.#o.get ? this.#o.get() : this.#own;
  }

  set key(key: string | null) {
    if (this.#o.set) this.#o.set(key);
    else this.#own = key;
  }

  /** A stop's element, when it is rendered. */
  el(key: string): HTMLElement | null {
    const selector = this.#o.selector?.(key) ?? `[data-id="${CSS.escape(key)}"]`;
    return this.#o.root()?.querySelector<HTMLElement>(selector) ?? null;
  }

  /** Put DOM focus on the focused stop now, if the view follows it or `force` asks. */
  sync(force = false): void {
    const root = this.#o.root();
    if (!root) return;
    const active = document.activeElement;
    const follows = this.#o.follows({
      idle: active === null || active === document.body,
      inside: root.contains(active),
    });
    if (!shouldSync({ paused: this.#o.paused?.() ?? false, force, follows })) return;
    const key = this.key;
    const el = (key === null ? null : this.el(key)) ?? (this.#o.rootWhenEmpty ? root : null);
    if (!el || active === el) return;
    el.focus({ preventScroll: true });
    if (el !== root) this.#scroll(el);
  }

  /**
   * Once the DOM has caught up, put DOM focus on the focused stop whatever has it now, and bring the stop
   * into sight (behind a dialog too, when it is the dialog that holds focus).
   */
  refocus(): void {
    void tick().then(() => {
      this.sync(true);
      const key = this.key;
      const el = key === null ? null : this.el(key);
      if (el) this.#scroll(el);
    });
  }

  #scroll(el: HTMLElement): void {
    if (this.#o.scroll) el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /** Move the focus to `key` and DOM focus with it. False when there is nowhere to go. */
  focus(key: string | null): boolean {
    if (key === null) return false;
    this.key = key;
    this.refocus();
    return true;
  }
}
