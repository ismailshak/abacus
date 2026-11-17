/**
 * A key that is held, not pressed: it starts on keydown (never on auto-repeat) and ends on keyup,
 * window blur or the tab being hidden, so a missed keyup (alt-tab, a dialog) cannot leave it stuck.
 * The key sequencer only sees keydown, so a hold has its own listeners. Unit tested in test/ui-peek.test.ts.
 */

export interface HoldOptions {
  /** The `KeyboardEvent.key` that holds, e.g. "r". Matched exactly on keydown (so Shift+R is not r), case-insensitively on keyup. */
  key: string;
  /** Asked on keydown: false when the hold must not start (a modal is open, a drag is running). */
  enabled: () => boolean;
  /** True for a target the user is typing into. */
  isTyping: (target: EventTarget | null) => boolean;
  onChange: (held: boolean) => void;
}

/** Install the hold on `win` and `doc`. Returns a function that removes it (and ends a running hold). */
export function holdKey(win: EventTarget, doc: EventTarget & { hidden: boolean }, o: HoldOptions): () => void {
  let held = false;
  const set = (on: boolean): void => {
    if (held === on) return;
    held = on;
    o.onChange(on);
  };
  const keydown = (ev: Event): void => {
    const e = ev as KeyboardEvent;
    if (e.repeat || held || e.isComposing || e.defaultPrevented) return;
    if (e.key !== o.key || e.ctrlKey || e.altKey || e.metaKey) return;
    if (!o.enabled() || o.isTyping(e.target)) return;
    set(true);
  };
  const keyup = (ev: Event): void => {
    if ((ev as KeyboardEvent).key.toLowerCase() === o.key.toLowerCase()) set(false);
  };
  const blur = (): void => set(false);
  const visibility = (): void => {
    if (doc.hidden) set(false);
  };
  win.addEventListener("keydown", keydown);
  win.addEventListener("keyup", keyup);
  win.addEventListener("blur", blur);
  doc.addEventListener("visibilitychange", visibility);
  return () => {
    win.removeEventListener("keydown", keydown);
    win.removeEventListener("keyup", keyup);
    win.removeEventListener("blur", blur);
    doc.removeEventListener("visibilitychange", visibility);
    set(false);
  };
}
