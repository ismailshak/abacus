/**
 * The one pop-up menu (PopupMenu.svelte, mounted by Shell): drawn in the app's theme, at the pointer.
 * context-menu.ts opens it for right-clicks; the logic it runs on is popup-menu.ts.
 */
import type { MenuItem, Point } from "./popup-menu.ts";

export interface PopupMenuRequest {
  items: MenuItem[];
  /** Viewport point the menu opens at: the pointer. */
  at: Point;
  /**
   * What was clicked. The menu joins the open modal <dialog> around it, if any: a modal makes
   * everything outside it inert, top layer or not.
   */
  from: Element;
  /** Outlined while the menu is open, as macOS rings the item a menu is for. */
  mark?: HTMLElement | null;
  /** The menu's accessible name. */
  label?: string;
}

export interface OpenPopupMenu extends PopupMenuRequest {
  /** Bumped on every open, so opening again (another right-click) starts afresh. */
  serial: number;
}

class PopupMenuState {
  /** Raw: the items hold functions and the request holds elements, none of which need proxying. */
  open = $state.raw<OpenPopupMenu | null>(null);
}

export const popupMenu = new PopupMenuState();

let serial = 0;

/** Show `req.items` at `req.at`, replacing any menu already open. A menu with no items does not open. */
export function showPopupMenu(req: PopupMenuRequest): void {
  if (req.items.length === 0) return;
  popupMenu.open = { ...req, serial: ++serial };
}

export function closePopupMenu(): void {
  popupMenu.open = null;
}
