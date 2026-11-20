/**
 * Right-click menus in the desktop app. Elements that have a menu carry `data-ctx="<kind>"`; the
 * component that owns them registers a resolver for that kind, which says what the element is (a
 * MenuTarget, see menu-spec.ts) and how to move focus to it. One delegated `contextmenu` listener
 * then focuses the target, builds its menu from the command registry, and shows it as the app's own
 * themed menu (PopupMenu.svelte); an item runs its command through keyboard.ts as its keys would.
 *
 * The browser build keeps the browser's own menu (see OWN_MENUS). In the app, WebKit's own menu (Reload,
 * Inspect Element) never shows: text fields and selected text keep the native one (Cut, Copy, Paste,
 * Look Up), links get a small Open Link / Copy Link menu, and everything else gets no menu.
 */
import { copyWithToast } from "./copy.ts";
import { isWebUrl, openExternal } from "./external.ts";
import { canRun, describeTarget, isTypingTarget, runCommand } from "./keyboard.ts";
import { menuFor, type CommandEntry, type MenuTarget } from "./menu-spec.ts";
import { isNative } from "./native.ts";
import { fromSpec, type MenuItem } from "./popup-menu.ts";
import { showPopupMenu } from "./popup-menu.svelte.ts";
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

/** The nearest marked element around `el` that a resolver recognises, with that element. */
function resolveHit(el: Element): { hit: ContextHit; node: HTMLElement } | null {
  for (
    let node = el.closest<HTMLElement>("[data-ctx]");
    node;
    node = node.parentElement?.closest("[data-ctx]") ?? null
  ) {
    const list = resolvers.get(node.dataset["ctx"] ?? "") ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const hit = list[i]?.(node);
      if (hit) return { hit, node };
    }
  }
  return null;
}

/** The facts `keepsNativeMenu` needs, so the decision is testable without a DOM. */
export interface ContextInfo {
  defaultPrevented: boolean;
  /** The click is in a text field or editable text. */
  editable: boolean;
  /** The click is on selected text. */
  selected: boolean;
}

/**
 * Text fields and selected text keep the webview's menu (Cut, Copy, Paste, Look Up), as does an event
 * something else already handled. Links do not: WebKit's Open Link can navigate inside the webview.
 */
export function keepsNativeMenu(c: ContextInfo): boolean {
  return c.defaultPrevented || c.editable || c.selected;
}

function contextInfo(e: MouseEvent, el: Element): ContextInfo {
  const sel = window.getSelection();
  return {
    defaultPrevented: e.defaultPrevented,
    editable:
      isTypingTarget(describeTarget(el)) ||
      el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") !== null,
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

/** Open Link / Copy Link for a link, in place of WebKit's menu. */
function linkItems(href: string): MenuItem[] {
  return [
    ...(isWebUrl(href) ? [{ kind: "action" as const, label: "Open Link", run: () => openExternal(href) }] : []),
    { kind: "action", label: "Copy Link", run: () => void copyWithToast(href, "link") },
  ];
}

/** Targets that are a background rather than a thing: no ring around them while their menu is open. */
const BACKGROUNDS: ReadonlySet<MenuTarget["kind"]> = new Set(["lane", "board", "graph"]);

function onContextMenu(e: MouseEvent): void {
  if (!(e.target instanceof Element) || keepsNativeMenu(contextInfo(e, e.target))) return;
  // From here WebKit's menu never shows, whether or not we have one of our own.
  e.preventDefault();
  const at = { x: e.clientX, y: e.clientY };
  const link = e.target.closest<HTMLAnchorElement>("a[href]");
  if (link) return showPopupMenu({ items: linkItems(link.href), at, from: link, label: "Link" });
  const found = resolveHit(e.target);
  if (!found?.hit.focus()) return;
  const { hit, node } = found;
  const spec = menuFor(hit.target, { can: canRun });
  showPopupMenu({
    items: fromSpec(spec, (item) => pick(hit, item)),
    at,
    from: node,
    mark: BACKGROUNDS.has(hit.target.kind) ? null : node,
    ...(hit.id ? { label: hit.id } : {}),
  });
}

/**
 * Whether right-clicks get the app's own menus: in the desktop app only, for now. The browser build
 * keeps the browser's menu (Inspect Element and all); make this true to give it ours too.
 */
const OWN_MENUS = isNative;

/** One delegated listener for every right-click. A no-op in the browser build. */
export function installContextMenu(): void {
  if (!OWN_MENUS) return;
  document.addEventListener("contextmenu", onContextMenu);
}
