/**
 * Shows a MenuSpec as a native menu at the pointer. The only module that imports @tauri-apps/api, and
 * it is loaded on demand (context-menu.ts), so the browser build never runs it.
 */
import {
  Menu,
  type CheckMenuItemOptions,
  type MenuItemOptions,
  type PredefinedMenuItemOptions,
  type SubmenuOptions,
} from "@tauri-apps/api/menu";
import { menuText, type CommandEntry, type MenuEntry, type MenuSpec } from "./menu-spec.ts";

type ItemOptions = MenuItemOptions | CheckMenuItemOptions | SubmenuOptions | PredefinedMenuItemOptions;

function toOptions(entry: MenuEntry, onPick: (item: CommandEntry) => void): ItemOptions {
  switch (entry.kind) {
    case "separator":
      return { item: "Separator" };
    case "submenu":
      return { text: entry.label, items: entry.items.map((e) => toOptions(e, onPick)) };
    case "command": {
      const item: MenuItemOptions = { text: menuText(entry), action: () => onPick(entry) };
      // A check item needs `checked` set either way, or the shell takes it for a plain item.
      return entry.checked === undefined ? item : { ...item, checked: entry.checked };
    }
  }
}

/** The last menu shown; freed when the next one opens (its items' actions may still be on their way). */
let shown: Menu | null = null;

/** Pop up `spec` at the pointer. `onPick` runs when an item is chosen. */
export async function popupMenu(spec: MenuSpec, onPick: (item: CommandEntry) => void): Promise<void> {
  const menu = await Menu.new({ items: spec.map((e) => toOptions(e, onPick)) });
  const previous = shown;
  shown = menu;
  void previous?.close();
  // Not awaited: on macOS the shell may sit in the menu's tracking loop until it closes.
  void menu.popup().catch((err: unknown) => console.error("menu popup failed", err));
}
