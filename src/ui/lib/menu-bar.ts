/**
 * The macOS menu bar in the desktop app: Tauri's standard menus (app, File, Edit, View, Window, Help)
 * plus the app's own items from `menuBar` (menu-spec.ts). Choosing an item runs its command as its keys
 * would. Loaded on demand by MenuBar.svelte, so the browser build never imports @tauri-apps/api.
 *
 * main.rs builds the same standard menus for the time before the page loads (and for the error window);
 * this replaces them once the page is up.
 */
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { runCommand } from "./keyboard.ts";
import type { KeyScope } from "./keys.ts";
import { barEnabled, menuBar, menuText, type CommandEntry, type MenuEntry } from "./menu-spec.ts";
import { openSettings } from "./ui.svelte.ts";

/**
 * Settings… in the app menu, where main.rs puts its own. main.rs's item (id "settings") opens config.json,
 * for the time before the page loads; this one has another id and opens the settings dialog, from any
 * view or dialog, as macOS apps do.
 */
const SETTINGS = { text: "Settings…", accelerator: "CmdOrCtrl+,", action: openSettings };
/** Where main.rs puts Settings… in the app menu: after About and its separator. */
const SETTINGS_AT = 2;

export interface MenuBarHandle {
  /** Grey out the items whose keys would not run in `scope`. */
  setScope: (scope: KeyScope | null) => void;
}

type Item = MenuItem | PredefinedMenuItem | Submenu;

interface Live {
  entry: CommandEntry;
  item: MenuItem;
  enabled: boolean;
}

async function separator(): Promise<PredefinedMenuItem> {
  return PredefinedMenuItem.new({ item: "Separator" });
}

async function build(entry: MenuEntry, scope: KeyScope | null, live: Live[]): Promise<Item> {
  switch (entry.kind) {
    case "separator":
      return separator();
    case "submenu": {
      const items = await Promise.all(entry.items.map((e) => build(e, scope, live)));
      return Submenu.new({ text: entry.label, items });
    }
    case "command": {
      // No menu bar item is a check item (menuBar sets no `checked`), so a plain item will do.
      const enabled = barEnabled(entry, scope);
      const item = await MenuItem.new({
        text: menuText(entry),
        enabled,
        action: () => void runCommand(entry.command, entry.seq),
      });
      live.push({ entry, item, enabled });
      return item;
    }
  }
}

/** Make the menu bar the app's, with its items enabled for `scope`. */
export async function installMenuBar(scope: KeyScope | null): Promise<MenuBarHandle> {
  const menu = await Menu.default();
  const top = (await menu.items()).filter((i): i is Submenu => i instanceof Submenu);
  const titled = new Map(await Promise.all(top.map(async (s) => [await s.text(), s] as const)));

  await top[0]?.insert([await MenuItem.new(SETTINGS), await separator()], SETTINGS_AT);

  const live: Live[] = [];
  for (const section of menuBar()) {
    const sub = titled.get(section.menu);
    if (!sub || section.items.length === 0) continue;
    const items = await Promise.all(section.items.map((e) => build(e, scope, live)));
    const hasOwn = (await sub.items()).length > 0;
    if (section.at === "start") await sub.prepend(hasOwn ? [...items, await separator()] : items);
    else await sub.append(hasOwn ? [await separator(), ...items] : items);
  }
  await menu.setAsAppMenu();

  return {
    setScope: (next) => {
      for (const l of live) {
        const enabled = barEnabled(l.entry, next);
        if (enabled === l.enabled) continue;
        l.enabled = enabled;
        void l.item.setEnabled(enabled).catch((err: unknown) => console.error("menu bar update failed", err));
      }
    },
  };
}
