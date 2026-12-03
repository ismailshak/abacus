/**
 * The shared tooltip, DOM side: the `use:tooltip` action, the `use:linkTooltips` action for links in
 * rendered markdown, the window listeners that dismiss it and the Shift+K command. The timing, placement
 * and dismissal rules are in tooltip-core.ts; Tooltip.svelte draws what `tip.current` holds.
 *
 *   <button use:tooltip={{ text: "Copy", placement: "bottom" }}>   // placement defaults to "top"
 *   <span use:tooltip={maybeText}>                                   // a string, or null/undefined for none
 *   <button use:tooltip={{ text: "Theme", command: "theme.menu" }}> // shows "Theme" then a t key cap
 *   <div class="prose" use:linkTooltips>                             // each link's URL, on hover and focus
 *
 *   <div use:tooltip={{ text: "proj-1 · Title", content: rich }}>   // `rich` is a snippet drawn instead of the text
 *
 * `text` is always the plain-text label screen readers get; `content` (a Svelte snippet) only changes
 * what the layer draws. Plain text gets the command's key caps from the layer; a snippet draws them where
 * it wants with <Shortcut command=...>.
 *
 * Give `command` whenever the element does what a key in lib/keys.ts does: the tooltip then names
 * that key, read from the keymap, so it stays right when a binding changes.
 *
 * Screen readers: the action gives the element an aria-label when it has no text of its own, else an
 * aria-description, unless the element already sets that attribute itself.
 */
import { createRawSnippet, type Snippet } from "svelte";
import { linkTipText } from "./external.ts";
import { escapeHtml } from "./markdown.ts";
import { shortcutHint } from "./keys.ts";
import { TooltipController, type Placement, type Shown, type TipSpec } from "./tooltip-core.ts";

export type TooltipParam =
  | string
  | null
  | undefined
  | {
      text: string | null | undefined;
      placement?: Placement;
      /** A keys.ts command this element also runs: screen readers get "Theme (t)", and the layer draws its key as caps after `text` (a `content` snippet places them itself, with Shortcut.svelte). */
      command?: string;
      /** Rich content drawn in the layer instead of `text`. Visual only: `text` stays the accessible label. */
      content?: Snippet;
    };

/** What the layer draws. A fresh object per show, so the layer repositions even for the same target. */
export const tip = $state<{ current: { id: number; anchor: HTMLElement; spec: TipSpec } | null }>({ current: null });

const params = new WeakMap<HTMLElement, TooltipParam>();
/** Every live target, in no order, for finding the first tooltip inside a card. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain bookkeeping, nothing renders from it
const targets = new Set<HTMLElement>();
let hovered: HTMLElement | null = null;
let seq = 0;

const controller = new TooltipController<HTMLElement>((s: Shown<HTMLElement> | null) => {
  tip.current = s ? { id: ++seq, anchor: s.target, spec: s.spec } : null;
});

/** What screen readers get: the text, plus the command's key in words ("Theme (t)"). */
function ariaTextOf(spec: TipSpec | null): string | null {
  if (!spec) return null;
  const hint = spec.command ? shortcutHint(spec.command) : null;
  return hint ? `${spec.text} (${hint})` : spec.text;
}

function specOf(el: HTMLElement): TipSpec | null {
  const p = params.get(el);
  const o = typeof p === "object" && p !== null ? p : null;
  const text = typeof p === "string" ? p : o?.text;
  if (!text) return null;
  const spec: TipSpec = { text, placement: o?.placement ?? "top" };
  // Only set when given, so a plain tooltip's spec has no undefined fields.
  if (o?.command) spec.command = o.command;
  if (o?.content) spec.content = o.content;
  return spec;
}

let windowReady = false;
function ensureWindowListeners(): void {
  if (windowReady) return;
  windowReady = true;
  // Scroll does not bubble, so capture it to hear the lane and modal scrollers too.
  window.addEventListener("scroll", () => controller.scrolled(), { capture: true, passive: true });
  window.addEventListener(
    "focusin",
    (e) => controller.focusMoved(e.target instanceof HTMLElement && targets.has(e.target) ? e.target : null),
    true,
  );
  window.addEventListener("blur", () => controller.hide());
  document.addEventListener("visibilitychange", () => document.hidden && controller.hide());
  // Escape closes only the tooltip. In the capture phase on window it runs before every other handler
  // (FilterMenu, TopBar, Board drag, EditableText, Relations, keys.ts); stopping the event there keeps
  // them from seeing it, and preventing the default keeps a native <dialog> from cancelling. With no
  // tooltip showing it does nothing, so Escape behaves as before.
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && controller.escape()) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}

const SET_ATTR = "data-tooltip-attr";

function describe(el: HTMLElement, text: string | null): void {
  // Drop what a previous text set, then set for the current one.
  const prev = el.getAttribute(SET_ATTR);
  if (prev) {
    el.removeAttribute(prev);
    el.removeAttribute(SET_ATTR);
  }
  if (!text) return;
  if (!el.hasAttribute("aria-label") && (el.textContent ?? "").trim() === "") {
    el.setAttribute("aria-label", text);
    el.setAttribute(SET_ATTR, "aria-label");
  } else if (!el.hasAttribute("aria-description")) {
    el.setAttribute("aria-description", text);
    el.setAttribute(SET_ATTR, "aria-description");
  }
}

export function tooltip(
  node: HTMLElement,
  param: TooltipParam,
): { update: (p: TooltipParam) => void; destroy: () => void } {
  ensureWindowListeners();
  params.set(node, param);
  targets.add(node);
  node.dataset["tooltip"] = "";
  describe(node, ariaTextOf(specOf(node)));

  // Only the pointer shows a tooltip on its own. Keyboard focus never does: moving through the app
  // would pop one at every stop. Shift+K (toggleTooltip) shows the focused element's on demand.
  const onEnter = (): void => {
    hovered = node;
    const spec = specOf(node);
    if (spec) controller.enter(node, spec);
  };
  const onLeave = (): void => {
    if (hovered === node) hovered = null;
    controller.leave(node);
  };
  const onBlur = (): void => controller.leave(node);
  const onPress = (): void => controller.leave(node);

  node.addEventListener("mouseenter", onEnter);
  node.addEventListener("mouseleave", onLeave);
  node.addEventListener("blur", onBlur);
  node.addEventListener("pointerdown", onPress);

  return {
    update(next) {
      params.set(node, next);
      const spec = specOf(node);
      describe(node, ariaTextOf(spec));
      controller.update(node, spec);
    },
    destroy() {
      node.removeEventListener("mouseenter", onEnter);
      node.removeEventListener("mouseleave", onLeave);
      node.removeEventListener("blur", onBlur);
      node.removeEventListener("pointerdown", onPress);
      if (hovered === node) hovered = null;
      targets.delete(node);
      controller.removed(node);
    },
  };
}

/**
 * Hover and focus popovers for the links inside rendered markdown, which `use:tooltip` cannot reach
 * because `{@html}` output has no per-link hook. Put `use:linkTooltips` on the container: one set of
 * listeners covers every `a[href]` in it, and the layer, timing and dismissal are the shared ones.
 * Unlike other tooltips this also shows on keyboard focus (`:focus-visible`, so a mouse press does not
 * bring it back): tabbing to a link is the only way to see where it goes before pressing Enter.
 */
export function linkTooltips(node: HTMLElement): { destroy: () => void } {
  ensureWindowListeners();
  const linkOf = (e: Event): HTMLAnchorElement | null => {
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    return a instanceof HTMLAnchorElement && node.contains(a) ? a : null;
  };
  const specOfLink = (a: HTMLAnchorElement): TipSpec | null => {
    const url = linkTipText(a.getAttribute("href"), a.textContent ?? "");
    if (!url) return null;
    const content = createRawSnippet(() => ({ render: () => `<span class="tip-url">${escapeHtml(url)}</span>` }));
    return { text: url, placement: "top", content };
  };
  // The same link re-entered (moving between its inner elements) must not rebuild the spec: a new
  // snippet each time would redraw the layer for nothing.
  const specs = new WeakMap<HTMLAnchorElement, TipSpec | null>();
  const cached = (a: HTMLAnchorElement): TipSpec | null => {
    if (!specs.has(a)) specs.set(a, specOfLink(a));
    return specs.get(a) ?? null;
  };

  // The last link given to the controller, so teardown can cancel a pending or shown tooltip for it.
  let last: HTMLAnchorElement | null = null;

  const onOver = (e: PointerEvent): void => {
    const a = linkOf(e);
    const spec = a && cached(a);
    if (a && spec) {
      last = a;
      controller.enter(a, spec);
    }
  };
  const onOut = (e: PointerEvent): void => {
    const a = linkOf(e);
    if (a && !(e.relatedTarget instanceof Node && a.contains(e.relatedTarget))) controller.leave(a);
  };
  const onFocusIn = (e: FocusEvent): void => {
    const a = linkOf(e);
    const spec = a && cached(a);
    // The window's focusin listener has already dropped any other tooltip by now.
    if (a && spec && a.matches(":focus-visible")) {
      last = a;
      controller.show(a, spec);
    }
  };
  const onFocusOut = (e: FocusEvent): void => {
    const a = linkOf(e);
    if (a) controller.leave(a);
  };
  const onPress = (e: Event): void => {
    const a = linkOf(e);
    if (a) controller.leave(a);
  };

  node.addEventListener("pointerover", onOver);
  node.addEventListener("pointerout", onOut);
  node.addEventListener("focusin", onFocusIn);
  node.addEventListener("focusout", onFocusOut);
  node.addEventListener("pointerdown", onPress);
  return {
    destroy() {
      node.removeEventListener("pointerover", onOver);
      node.removeEventListener("pointerout", onOut);
      node.removeEventListener("focusin", onFocusIn);
      node.removeEventListener("focusout", onFocusOut);
      node.removeEventListener("pointerdown", onPress);
      // The links go with the container (a section switching to its editor, another bead opening): drop a
      // tooltip for the last one, shown or still waiting on its delay.
      if (last) controller.removed(last);
    },
  };
}

/**
 * The element Shift+K explains: the last hovered target if the mouse is still over it, else the
 * focused element. A focused card is not a target itself and its priority, due date and tags are not
 * focusable, so K on a focused card shows the first tooltip inside it in document order (the priority
 * tag), not a combined one: one short line, always the same place, and a mouse hover reaches the rest.
 */
function kTarget(): HTMLElement | null {
  if (hovered && hovered.isConnected && hovered.matches(":hover")) return hovered;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  if (targets.has(active)) return active;
  for (const el of active.querySelectorAll<HTMLElement>("[data-tooltip]")) if (targets.has(el)) return el;
  return null;
}

/** The `tooltip.show` command: toggles. False (key keeps its default) when there is nothing to explain. */
export function toggleTooltip(): boolean {
  if (controller.shown) {
    controller.hide();
    return true;
  }
  const el = kTarget();
  const spec = el && specOf(el);
  if (!el || !spec) return false;
  controller.show(el, spec);
  return true;
}
