/**
 * Menus built from the command registry. Pure: what a right-click on each kind of target offers, as a
 * MenuSpec that PopupMenu.svelte shows (popup-menu.ts fromSpec turns it into menu items). Labels come from COMMAND_HELP
 * (`menuLabel ?? label`) and keys from BINDINGS, so a menu item names the keys that do the same thing,
 * and choosing it runs the same command with the same sequence (keyboard.ts runCommand).
 *
 * The macOS menu bar's own items come from here too (`menuBar`), shown by menu-bar.ts.
 */
import { BINDINGS, COMMAND_HELP, keyCaps, type Binding, type KeyScope } from "./keys.ts";

/** A command to run with `seq`, the sequence its keys produce ("d d", "m 3", "2"). */
export interface CommandEntry {
  kind: "command";
  command: string;
  seq: string;
  label: string;
  /** The keys, as shown to people ("d d", "↵"). */
  key: string;
  /** Set for an item that shows a check mark (true: checked). */
  checked?: boolean;
}

export interface SubmenuEntry {
  kind: "submenu";
  label: string;
  items: MenuEntry[];
}

export interface SeparatorEntry {
  kind: "separator";
}

export type MenuEntry = CommandEntry | SubmenuEntry | SeparatorEntry;
export type MenuSpec = MenuEntry[];

export interface MenuContext {
  /** Whether the command would run now with this sequence (keyboard.ts canRun). Items that would not are left out. */
  can: (command: string, seq: string) => boolean;
  bindings?: readonly Binding[];
}

/** Facts about a bead on the board, for its card's menu. */
export interface BeadFacts {
  /** Lane names in board order. */
  lanes: readonly string[];
  /** Index in `lanes` of the lane the bead's status puts it in, or -1. */
  lane: number;
  priority: number;
  hasLink: boolean;
}

/** What was right-clicked, with what its menu needs to know. */
export type MenuTarget =
  /** A card on the board. `inGroup`: it is a subtask in a group, so its menu can fold the group away. */
  | { kind: "card"; bead: BeadFacts; inGroup?: boolean }
  /** A subtask group's header on the board; `bead` is its parent's, or null when the parent is unknown. */
  | { kind: "header"; folded: boolean; bead: BeadFacts | null }
  /** A lane's empty space. */
  | { kind: "lane"; hasGroups: boolean; filtering: boolean }
  /** The board around the lanes. */
  | { kind: "board"; filtering: boolean }
  /** A row in the Big Picture's needs-attention drawer. */
  | { kind: "attention" }
  /** A row in the Big Picture's epic tree. */
  | { kind: "tree"; row: "epic" | "bucket" | "loose"; foldable: boolean; folded: boolean; hasNext: boolean }
  /** A bead in the dependency graph. */
  | { kind: "graph-node"; isRoot: boolean; hasEpic: boolean }
  /** The dependency graph's background. `hops` is null unless the graph is around a bead. */
  | { kind: "graph"; hops: 1 | 2 | null; showClosed: boolean; canScopeUp: boolean };

/** The key scope a target's commands run in. */
export function scopeFor(target: MenuTarget): KeyScope {
  switch (target.kind) {
    case "card":
    case "header":
    case "lane":
    case "board":
      return "board";
    case "attention":
      return "attention";
    case "tree":
      return "tree";
    case "graph-node":
    case "graph":
      return "graph";
  }
}

const HELP = new Map(COMMAND_HELP.map((h) => [h.command, h]));

/** A command's label in a menu. */
export function menuLabel(command: string): string {
  const h = HELP.get(command);
  return h?.menuLabel ?? h?.label ?? command;
}

/**
 * The text a native menu shows for an item: its label, then its keys. Native menus can only show a
 * modifier plus one key as a shortcut, and the vim sequences here ("d d", "z a") are neither.
 */
export function menuText(entry: CommandEntry): string {
  return `${entry.label}  (${entry.key})`;
}

/**
 * A menu item for `command` in `scope`: its first sequence there, or `opts.seq`. Null when the
 * sequence is not bound in that scope or the command would not run now.
 */
export function commandItem(
  command: string,
  scope: KeyScope,
  ctx: MenuContext,
  opts: { seq?: string; label?: string; checked?: boolean } = {},
): CommandEntry | null {
  const bindings = ctx.bindings ?? BINDINGS;
  const bound = bindings.filter((b) => b.command === command && b.scopes.includes(scope)).map((b) => b.seq);
  const seq = opts.seq ?? bound[0];
  if (seq === undefined || !bound.includes(seq) || !ctx.can(command, seq)) return null;
  const entry: CommandEntry = {
    kind: "command",
    command,
    seq,
    label: opts.label ?? menuLabel(command),
    key: keyCaps(seq).join(" "),
  };
  if (opts.checked !== undefined) entry.checked = opts.checked;
  return entry;
}

const SEPARATOR: SeparatorEntry = { kind: "separator" };

/** A submenu, or null when none of its items apply. */
export function submenu(label: string, items: readonly (MenuEntry | null)[]): SubmenuEntry | null {
  const kept = tidy(items);
  return kept.length === 0 ? null : { kind: "submenu", label, items: kept };
}

/** Drop the items that do not apply, and separators with nothing to separate. */
export function tidy(items: readonly (MenuEntry | null)[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const item of items) {
    if (item === null) continue;
    if (item.kind === "separator" && (out.length === 0 || out.at(-1)?.kind === "separator")) continue;
    out.push(item);
  }
  if (out.at(-1)?.kind === "separator") out.pop();
  return out;
}

/** Lanes reachable by m 1 to m 9. */
const MOVE_KEYS = 9;
const PRIORITIES = [0, 1, 2, 3, 4];

function cardItems(bead: BeadFacts, ctx: MenuContext, inGroup = false): (MenuEntry | null)[] {
  const s: KeyScope = "board";
  return [
    commandItem("card.open", s, ctx),
    bead.hasLink ? commandItem("card.link", s, ctx) : null,
    commandItem("card.graph", s, ctx),
    commandItem("card.edit", s, ctx),
    SEPARATOR,
    submenu(
      menuLabel("card.moveTo"),
      bead.lanes
        .slice(0, MOVE_KEYS)
        .map((name, i) =>
          commandItem("card.moveTo", s, ctx, { seq: `m ${i + 1}`, label: name, checked: i === bead.lane }),
        ),
    ),
    submenu(
      menuLabel("card.priority"),
      PRIORITIES.map((p) =>
        commandItem("card.priority", s, ctx, { seq: String(p), label: `P${p}`, checked: p === bead.priority }),
      ),
    ),
    SEPARATOR,
    // z c on a subtask folds the group it is in, as it does on the group's head.
    inGroup ? commandItem("fold.close", s, ctx, { label: "Fold group" }) : null,
    SEPARATOR,
    commandItem("card.copyId", s, ctx),
    commandItem("card.copyLink", s, ctx),
    SEPARATOR,
    commandItem("card.delete", s, ctx),
  ];
}

/** The context menu for a target. Empty when nothing applies. */
export function menuFor(target: MenuTarget, ctx: MenuContext): MenuSpec {
  const s = scopeFor(target);
  const item = (command: string, opts?: { seq?: string; label?: string; checked?: boolean }) =>
    commandItem(command, s, ctx, opts);
  switch (target.kind) {
    case "card":
      return tidy(cardItems(target.bead, ctx, target.inGroup));
    case "header":
      return tidy([
        item(target.folded ? "fold.open" : "fold.close"),
        item("fold.openAll"),
        item("fold.closeAll"),
        SEPARATOR,
        ...(target.bead ? cardItems(target.bead, ctx) : []),
      ]);
    case "lane":
      return tidy([
        ...(target.hasGroups ? [item("fold.openAll"), item("fold.closeAll")] : []),
        SEPARATOR,
        target.filtering ? item("filter.clear") : null,
      ]);
    case "board":
      return tidy([target.filtering ? item("filter.clear") : null]);
    case "attention":
      return tidy([
        item("attention.open"),
        item("attention.graph"),
        SEPARATOR,
        item("card.copyId"),
        item("card.copyLink"),
      ]);
    case "tree": {
      const epic = target.row === "epic";
      return tidy([
        epic ? item("tree.open") : null,
        target.hasNext ? item("tree.openNext") : null,
        epic ? item("tree.graph") : null,
        SEPARATOR,
        target.foldable ? item(target.folded ? "tree.foldOpen" : "tree.foldClose") : null,
        item("tree.foldOpenAll"),
        item("tree.foldCloseAll"),
        SEPARATOR,
        epic ? item("filter.thisEpic") : null,
      ]);
    }
    case "graph-node":
      return tidy([
        item("graph.open"),
        target.isRoot ? null : item("graph.centre"),
        target.hasEpic ? item("graph.epic") : null,
        SEPARATOR,
        item("card.copyId"),
        item("card.copyLink"),
      ]);
    case "graph":
      return tidy([
        item("graph.fit"),
        item("graph.zoomIn"),
        item("graph.zoomOut"),
        SEPARATOR,
        item("graph.toggleClosed", { checked: target.showClosed }),
        ...(target.hops === null
          ? []
          : [item("graph.hops1", { checked: target.hops === 1 }), item("graph.hops2", { checked: target.hops === 2 })]),
        SEPARATOR,
        target.canScopeUp ? item("graph.scopeUp") : null,
        item("graph.close"),
      ]);
  }
}

/** A standard macOS menu (Tauri's default menu bar, by title) that the app's own menu bar items join. */
export type BarMenu = "Edit" | "View" | "Help";

export interface BarSection {
  menu: BarMenu;
  /** Before the menu's own items, or after them. */
  at: "start" | "end";
  items: MenuSpec;
}

/**
 * The scope menu bar items take their keys from. Each item is bound here; `barEnabled` says whether its
 * keys would work in the scope of the moment.
 */
const BAR_SCOPE: KeyScope = "board";

/**
 * The menu bar's own items: commands that need no target, so they make sense with nothing right-clicked.
 * Every item is listed whatever the scope; the menu bar greys out the ones whose keys would not run now
 * (`barEnabled`). Their keys are bare, vim-style sequences, so they show in the label (`menuText`), not as
 * Cmd shortcuts.
 */
export function menuBar(bindings: readonly Binding[] = BINDINGS): BarSection[] {
  const ctx: MenuContext = { can: () => true, bindings };
  const item = (command: string) => commandItem(command, BAR_SCOPE, ctx);
  return [
    { menu: "Edit", at: "end", items: tidy([item("card.undo")]) },
    {
      menu: "View",
      at: "start",
      items: tidy([
        item("view.board"),
        item("view.bigPicture"),
        SEPARATOR,
        item("bead.goto"),
        item("search.focus"),
        item("filter.clear"),
        SEPARATOR,
        item("theme.menu"),
        item("theme.scheme"),
      ]),
    },
    { menu: "Help", at: "start", items: tidy([item("help.toggle")]) },
  ];
}

/** Whether a menu bar item's keys work in `scope`. Null (keys not set up yet) enables nothing. */
export function barEnabled(
  entry: CommandEntry,
  scope: KeyScope | null,
  bindings: readonly Binding[] = BINDINGS,
): boolean {
  return (
    scope !== null &&
    bindings.some((b) => b.command === entry.command && b.seq === entry.seq && b.scopes.includes(scope))
  );
}
