/**
 * Right-click menus in the desktop app. Elements that have a menu carry `data-ctx="<kind>"`; the
 * component that owns them registers a resolver for that kind, which says what the element is (a
 * MenuTarget, see menu-spec.ts) and how to move focus to it. One delegated `contextmenu` listener
 * then focuses the target, builds its menu from the command registry, and shows it natively; an item
 * runs its command through keyboard.ts as its keys would.
 *
 * The browser build keeps the browser's own menu, and text fields, links and selected text keep the
 * native one in both builds.
 */
import { canRun, isTypingTarget, runCommand } from "./keyboard.ts";
import { menuFor, type CommandEntry, type MenuSpec, type MenuTarget } from "./menu-spec.ts";
import { isNative } from "./native.ts";
import { showToast } from "./toasts.svelte.ts";

export interface ContextHit {
  target: MenuTarget;
  /** The bead the menu is about, for the message when it is gone by the time an item is chosen. */
  id?: string;
  /**
   * Move focus to the target, as a click would, so the commands act on it. Returns false when the
   * target is gone (its bead was deleted or filtered away). Called again before an item runs.
   */
  focus: () => boolean;
}

export type ContextResolver = (el: HTMLElement) => ContextHit | null;

const resolvers = new Map<string, ContextResolver[]>();

/** Give `[data-ctx=kind]` elements a menu. Returns a function that removes the resolver. */
export function registerContextTarget(kind: string, resolve: ContextResolver): () => void {
  const list = resolvers.get(kind) ?? [];
  list.push(resolve);
  resolvers.set(kind, list);
  return () => {
    const i = list.lastIndexOf(resolve);
    if (i >= 0) list.splice(i, 1);
  };
}

/** The nearest marked element around `el` that a resolver recognises. */
function resolveHit(el: Element): ContextHit | null {
  for (
    let node = el.closest<HTMLElement>("[data-ctx]");
    node;
    node = node.parentElement?.closest("[data-ctx]") ?? null
  ) {
    const list = resolvers.get(node.dataset["ctx"] ?? "") ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const hit = list[i]?.(node);
      if (hit) return hit;
    }
  }
  return null;
}

/** The facts `keepsNativeMenu` needs, so the decision is testable without a DOM. */
export interface ContextInfo {
  defaultPrevented: boolean;
  /** The click is in a text field or editable text. */
  editable: boolean;
  /** The click is on a link. */
  link: boolean;
  /** The click is on selected text. */
  selected: boolean;
}

/** Text fields, links and selected text keep the webview's menu (Copy, Paste, Look Up, Open Link). */
export function keepsNativeMenu(c: ContextInfo): boolean {
  return c.defaultPrevented || c.editable || c.link || c.selected;
}

function contextInfo(e: MouseEvent, el: Element): ContextInfo {
  const sel = window.getSelection();
  return {
    defaultPrevented: e.defaultPrevented,
    editable:
      isTypingTarget(el) ||
      el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") !== null,
    link: el.closest("a[href]") !== null,
    selected: !!sel && !sel.isCollapsed && sel.containsNode(el, true),
  };
}

/** Choosing an item: re-check the target is still there, then run the command as its keys would. */
function pick(hit: ContextHit, item: CommandEntry): void {
  if (!hit.focus()) {
    showToast(hit.id ? `${hit.id} is no longer here` : "That is no longer here");
    return;
  }
  runCommand(item.command, item.seq);
}

function onContextMenu(e: MouseEvent): void {
  if (!(e.target instanceof Element) || keepsNativeMenu(contextInfo(e, e.target))) return;
  const hit = resolveHit(e.target);
  if (!hit?.focus()) return;
  const spec: MenuSpec = menuFor(hit.target, { can: canRun });
  if (spec.length === 0) return;
  e.preventDefault();
  void import("./native-menu.ts")
    .then(({ popupMenu }) => popupMenu(spec, (item) => pick(hit, item)))
    .catch((err: unknown) => console.error("context menu failed", err));
}

/** One delegated listener for every right-click. A no-op in the browser build. */
export function installContextMenu(): void {
  if (!isNative) return;
  document.addEventListener("contextmenu", onContextMenu);
}
