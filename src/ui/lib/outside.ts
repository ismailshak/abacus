/**
 * The window events that dismiss a popover or menu: a press outside it, a scroll or wheel outside
 * it, the window resizing or losing focus. Popover.svelte and PopupMenu.svelte listen through it;
 * each says which of these close it and what counts as inside. swallowClick keeps a press that only
 * closed a menu from also clicking.
 */

export interface OutsideHandlers {
  /** A pointer press outside, seen in the capture phase before anything under it reacts. */
  press?: (e: PointerEvent) => void;
  /** Something outside scrolled. */
  scroll?: () => void;
  /** The wheel turned outside (scroll events also fire when focus scrolls a target into view). */
  wheel?: () => void;
  /** The window resized. */
  resize?: () => void;
  /** The window lost focus. */
  blur?: () => void;
}

/** Listen for `on`'s events outside `inside`; returns the function that stops listening. */
export function listenOutside(inside: (target: EventTarget | null) => boolean, on: OutsideHandlers): () => void {
  const stops: (() => void)[] = [];
  const add = <K extends keyof WindowEventMap>(
    type: K,
    fn: (e: WindowEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ): void => {
    window.addEventListener(type, fn, opts);
    stops.push(() => window.removeEventListener(type, fn, opts));
  };
  const { press, scroll, wheel, resize, blur } = on;
  if (press)
    add(
      "pointerdown",
      (e) => {
        if (!inside(e.target)) press(e);
      },
      { capture: true },
    );
  if (scroll)
    add(
      "scroll",
      (e) => {
        if (!inside(e.target)) scroll();
      },
      { capture: true },
    );
  if (wheel)
    add(
      "wheel",
      (e) => {
        if (!inside(e.target)) wheel();
      },
      { capture: true, passive: true },
    );
  if (resize) add("resize", () => resize());
  if (blur) add("blur", () => blur());
  return () => stops.forEach((stop) => stop());
}

/**
 * Eat the click that follows a press which only closed a menu (and its mousedown, which would move
 * focus), so the press does nothing else.
 */
export function swallowClick(): void {
  const eat = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "click") done();
  };
  const done = (): void => {
    window.removeEventListener("mousedown", eat, true);
    window.removeEventListener("click", eat, true);
    window.removeEventListener("pointerdown", done, true);
  };
  window.addEventListener("mousedown", eat, true);
  window.addEventListener("click", eat, true);
  // A press dragged off and released elsewhere never clicks: the next press stops the eating.
  window.addEventListener("pointerdown", done, true);
}
