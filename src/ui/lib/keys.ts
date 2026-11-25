/**
 * The keymap and multi-key sequence parsing. Pure; the DOM side lives in
 * keyboard.ts. To add a key, add a binding here and register a handler for its
 * command with `registerCommands` (see keyboard.ts).
 *
 * Key names: the KeyboardEvent `key` for printable characters (so "G" already
 * means Shift+g), "Space" for the space bar, and named keys ("Enter",
 * "ArrowLeft") with modifier prefixes: "C-" Ctrl, "A-" Alt, "M-" Meta, and
 * "S-" Shift (named keys only). A sequence is key names joined by spaces: "g x".
 */

/** Where a binding applies. "board": the board, no dialog open. "tree": the Big Picture's epic tree. "attention": the Big Picture's
 * needs-attention drawer, open and focused (view.ts picks between the two). "modal": the bead modal is open. "help": the help dialog
 * is open. "graph": the dependency graph overlay is open (and no dialog is on top of it). "edit": a text field is being edited; those
 * keys are handled by the field itself (EditableText), not the sequencer, and are listed here for the help dialog. "settings": the
 * settings dialog is open; it is a form, so no binding applies there. "goto": the go-to-bead box is open; its keys are its own, and only its
 * opening key (to focus it again) is bound. */
export type KeyScope = "board" | "tree" | "attention" | "modal" | "help" | "graph" | "edit" | "settings" | "goto";

export interface Binding {
  seq: string;
  command: string;
  scopes: readonly KeyScope[];
}

export interface CommandHelp {
  command: string;
  /** Help-dialog section. */
  group: string;
  /** Help-dialog description. */
  label: string;
  /** The label in a context menu or the menu bar, where the help label reads badly. Defaults to `label`. */
  menuLabel?: string;
}

/** Help-dialog section and description per command, in display order. Menus take their labels from here too. */
export const COMMAND_HELP: readonly CommandHelp[] = [
  { command: "focus.down", group: "Move focus", label: "Next card or group in lane" },
  { command: "focus.up", group: "Move focus", label: "Previous card or group in lane" },
  { command: "focus.left", group: "Move focus", label: "Lane to the left" },
  { command: "focus.right", group: "Move focus", label: "Lane to the right" },
  { command: "focus.first", group: "Move focus", label: "First card in lane" },
  { command: "focus.last", group: "Move focus", label: "Last card in lane" },
  { command: "card.open", group: "Card", label: "Open bead" },
  { command: "card.link", group: "Card", label: "Open external link" },
  { command: "card.copyId", group: "Card", label: "Copy the bead's ID", menuLabel: "Copy ID" },
  { command: "card.copyLink", group: "Card", label: "Copy a link to the bead", menuLabel: "Copy link" },
  {
    command: "card.graph",
    group: "Card",
    label: "Show the dependency graph around the bead",
    menuLabel: "Show dependency graph",
  },
  { command: "card.edit", group: "Card", label: "Edit description" },
  { command: "card.delete", group: "Card", label: "Delete bead (asks first)", menuLabel: "Delete…" },
  { command: "card.undo", group: "Card", label: "Undo a delete", menuLabel: "Undo delete" },
  { command: "fold.toggle", group: "Subtasks", label: "Fold or unfold the group", menuLabel: "Fold or unfold" },
  { command: "fold.open", group: "Subtasks", label: "Unfold the group", menuLabel: "Unfold" },
  { command: "fold.close", group: "Subtasks", label: "Fold the group", menuLabel: "Fold" },
  {
    command: "fold.openAll",
    group: "Subtasks",
    label: "Unfold every group in the lane",
    menuLabel: "Unfold all in lane",
  },
  { command: "fold.closeAll", group: "Subtasks", label: "Fold every group in the lane", menuLabel: "Fold all in lane" },
  { command: "card.moveLeft", group: "Card", label: "Move to previous lane" },
  { command: "card.moveRight", group: "Card", label: "Move to next lane" },
  { command: "card.moveTo", group: "Card", label: "Move to lane 1 to 9", menuLabel: "Move to lane" },
  { command: "card.priority", group: "Card", label: "Set priority P0 to P4", menuLabel: "Priority" },
  { command: "modal.back", group: "Bead modal", label: "Back to the bead you followed a link from" },
  { command: "modal.epic", group: "Bead modal", label: "Open this bead's epic" },
  { command: "modal.scrollDown", group: "Bead modal", label: "Scroll down" },
  { command: "modal.scrollUp", group: "Bead modal", label: "Scroll up" },
  { command: "modal.halfDown", group: "Bead modal", label: "Scroll down half a page" },
  { command: "modal.halfUp", group: "Bead modal", label: "Scroll up half a page" },
  { command: "modal.pageDown", group: "Bead modal", label: "Scroll down a page" },
  { command: "modal.pageUp", group: "Bead modal", label: "Scroll up a page" },
  { command: "modal.top", group: "Bead modal", label: "Scroll to the top" },
  { command: "modal.bottom", group: "Bead modal", label: "Scroll to the bottom" },
  { command: "modal.nextSection", group: "Bead modal", label: "Next section" },
  { command: "modal.prevSection", group: "Bead modal", label: "Previous section, or the start of this one" },
  { command: "find.open", group: "Bead modal", label: "Find in this bead" },
  { command: "find.next", group: "Bead modal", label: "Next match (Enter in the find box)" },
  { command: "find.prev", group: "Bead modal", label: "Previous match (Shift+Enter in the find box)" },
  { command: "text.save", group: "Editing text", label: "Save the open edit" },
  { command: "text.cancel", group: "Editing text", label: "Cancel the open edit" },
  { command: "search.focus", group: "Search and filter", label: "Search beads" },
  {
    command: "bead.goto",
    group: "Search and filter",
    label: "Go to a bead by ID or title",
    menuLabel: "Go to bead…",
  },
  { command: "filter.epic", group: "Search and filter", label: "Filter by epic" },
  { command: "filter.bucket", group: "Search and filter", label: "Filter by bucket" },
  { command: "filter.type", group: "Search and filter", label: "Filter by type" },
  { command: "filter.labels", group: "Search and filter", label: "Filter by label" },
  { command: "filter.priority", group: "Search and filter", label: "Filter by priority" },
  { command: "filter.assignee", group: "Search and filter", label: "Filter by assignee" },
  {
    command: "filter.thisEpic",
    group: "Search and filter",
    label: "Filter to this bead's epic",
    menuLabel: "Filter board to this epic",
  },
  { command: "filter.thisBucket", group: "Search and filter", label: "Filter to this bead's bucket" },
  { command: "filter.thisType", group: "Search and filter", label: "Filter to this bead's type" },
  { command: "filter.thisPriority", group: "Search and filter", label: "Filter to this bead's priority" },
  { command: "filter.thisAssignee", group: "Search and filter", label: "Filter to this bead's assignee" },
  { command: "filter.linked", group: "Search and filter", label: "Only beads with an external link" },
  { command: "filter.clear", group: "Search and filter", label: "Clear search and filters" },
  { command: "view.board", group: "Views", label: "Show the board", menuLabel: "Board" },
  { command: "view.bigPicture", group: "Views", label: "Show the big picture", menuLabel: "Big Picture" },
  { command: "tree.down", group: "Epic tree", label: "Next row" },
  { command: "tree.up", group: "Epic tree", label: "Previous row" },
  { command: "tree.first", group: "Epic tree", label: "First row" },
  { command: "tree.last", group: "Epic tree", label: "Last row" },
  { command: "tree.collapse", group: "Epic tree", label: "Fold the row, or go to its parent" },
  { command: "tree.expand", group: "Epic tree", label: "Unfold the row, or go to its first child" },
  { command: "tree.open", group: "Epic tree", label: "Open the epic (folds a bucket)", menuLabel: "Open epic" },
  {
    command: "tree.openNext",
    group: "Epic tree",
    label: "Open the row's next ready bead",
    menuLabel: "Open next ready bead",
  },
  {
    command: "tree.graph",
    group: "Epic tree",
    label: "Show the epic's dependency graph",
    menuLabel: "Show epic's graph",
  },
  { command: "tree.foldToggle", group: "Epic tree", label: "Fold or unfold the row", menuLabel: "Fold or unfold" },
  { command: "tree.foldOpen", group: "Epic tree", label: "Unfold the row", menuLabel: "Unfold" },
  { command: "tree.foldClose", group: "Epic tree", label: "Fold the row, or the one holding it", menuLabel: "Fold" },
  { command: "tree.foldOpenAll", group: "Epic tree", label: "Unfold every row", menuLabel: "Unfold all" },
  { command: "tree.foldCloseAll", group: "Epic tree", label: "Fold every row", menuLabel: "Fold all" },
  { command: "attention.toggle", group: "Needs attention", label: "Go to the needs-attention drawer, or close it" },
  { command: "attention.down", group: "Needs attention", label: "Next row in the column" },
  { command: "attention.up", group: "Needs attention", label: "Previous row in the column" },
  { command: "attention.left", group: "Needs attention", label: "Column to the left" },
  { command: "attention.right", group: "Needs attention", label: "Column to the right" },
  { command: "attention.open", group: "Needs attention", label: "Open bead" },
  {
    command: "attention.graph",
    group: "Needs attention",
    label: "Show the bead's dependency graph",
    menuLabel: "Show dependency graph",
  },
  { command: "attention.close", group: "Needs attention", label: "Close the drawer" },
  {
    command: "attention.switch",
    group: "Needs attention",
    label: "Switch between the tree and the drawer, keeping it open",
  },
  { command: "graph.down", group: "Dependency graph", label: "Move to the bead below" },
  { command: "graph.up", group: "Dependency graph", label: "Move to the bead above" },
  { command: "graph.left", group: "Dependency graph", label: "Move to the bead on the left" },
  { command: "graph.right", group: "Dependency graph", label: "Move to the bead on the right" },
  { command: "graph.open", group: "Dependency graph", label: "Open the focused bead", menuLabel: "Open bead" },
  {
    command: "graph.centre",
    group: "Dependency graph",
    label: "Centre the graph on the focused bead",
    menuLabel: "Centre on this bead",
  },
  {
    command: "graph.epic",
    group: "Dependency graph",
    label: "Go to the focused bead's epic",
    menuLabel: "Go to its epic",
  },
  {
    command: "graph.scopeUp",
    group: "Dependency graph",
    label: "Up a scope: the parent's graph",
    menuLabel: "Up a scope",
  },
  {
    command: "graph.hops1",
    group: "Dependency graph",
    label: "Around a bead: direct neighbours only",
    menuLabel: "Around a bead: 1 hop",
  },
  {
    command: "graph.hops2",
    group: "Dependency graph",
    label: "Around a bead: neighbours of neighbours too",
    menuLabel: "Around a bead: 2 hops",
  },
  {
    command: "graph.toggleClosed",
    group: "Dependency graph",
    label: "Show or hide closed beads",
    menuLabel: "Show closed beads",
  },
  { command: "graph.fit", group: "Dependency graph", label: "Fit the whole graph", menuLabel: "Fit" },
  { command: "graph.zoomIn", group: "Dependency graph", label: "Zoom in" },
  { command: "graph.zoomOut", group: "Dependency graph", label: "Zoom out" },
  { command: "graph.close", group: "Dependency graph", label: "Close the graph", menuLabel: "Close graph" },
  { command: "tooltip.show", group: "Other", label: "Show or hide the tooltip of the hovered or focused element" },
  { command: "theme.menu", group: "Other", label: "Choose theme", menuLabel: "Choose theme…" },
  { command: "theme.scheme", group: "Other", label: "Cycle light, dark, system" },
  { command: "settings.open", group: "Other", label: "Settings", menuLabel: "Settings…" },
  { command: "help.toggle", group: "Other", label: "Show or hide this help", menuLabel: "Keyboard shortcuts" },
  { command: "help.elsewhere", group: "Other", label: "Show or hide the keys for other places" },
];

/** The modifier of app-wide shortcuts such as find: Cmd ("M-") on Apple platforms, Ctrl ("C-") elsewhere. */
export const MOD: "M-" | "C-" = /Mac|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? "") ? "M-" : "C-";

const BOARD: readonly KeyScope[] = ["board"];
const MODAL: readonly KeyScope[] = ["modal"];
const BOARD_MODAL: readonly KeyScope[] = ["board", "modal"];
const EDIT: readonly KeyScope[] = ["edit"];
const ATTENTION: readonly KeyScope[] = ["attention"];
const TREE: readonly KeyScope[] = ["tree"];
const BIG_PICTURE: readonly KeyScope[] = ["tree", "attention"];
/** Every view, no dialog open. */
const VIEWS: readonly KeyScope[] = ["board", "tree", "attention"];
const VIEWS_MODAL: readonly KeyScope[] = [...VIEWS, "modal"];
const GRAPH: readonly KeyScope[] = ["graph"];
const ALL: readonly KeyScope[] = [...VIEWS, "modal", "help", "graph"];

export const BINDINGS: readonly Binding[] = [
  { seq: "j", command: "focus.down", scopes: BOARD_MODAL },
  { seq: "ArrowDown", command: "focus.down", scopes: BOARD },
  { seq: "k", command: "focus.up", scopes: BOARD_MODAL },
  { seq: "ArrowUp", command: "focus.up", scopes: BOARD },
  { seq: "h", command: "focus.left", scopes: BOARD_MODAL },
  { seq: "ArrowLeft", command: "focus.left", scopes: BOARD },
  { seq: "l", command: "focus.right", scopes: BOARD_MODAL },
  { seq: "ArrowRight", command: "focus.right", scopes: BOARD },
  { seq: "g g", command: "focus.first", scopes: BOARD },
  { seq: "Home", command: "focus.first", scopes: BOARD },
  { seq: "G", command: "focus.last", scopes: BOARD },
  { seq: "End", command: "focus.last", scopes: BOARD },
  { seq: "Enter", command: "card.open", scopes: BOARD },
  { seq: "Space", command: "card.open", scopes: BOARD },
  { seq: "g x", command: "card.link", scopes: BOARD_MODAL },
  { seq: "o", command: "card.link", scopes: MODAL },
  { seq: "y y", command: "card.copyId", scopes: BOARD_MODAL },
  { seq: "y x", command: "card.copyLink", scopes: BOARD_MODAL },
  { seq: "Backspace", command: "modal.back", scopes: MODAL },
  { seq: "A-ArrowLeft", command: "modal.back", scopes: MODAL },
  { seq: "g e", command: "modal.epic", scopes: MODAL },
  { seq: "r", command: "card.graph", scopes: BOARD_MODAL },
  { seq: "e", command: "card.edit", scopes: BOARD_MODAL },
  { seq: "d d", command: "card.delete", scopes: BOARD_MODAL },
  { seq: "u", command: "card.undo", scopes: BOARD_MODAL },
  { seq: "M-z", command: "card.undo", scopes: BOARD_MODAL },
  { seq: "z a", command: "fold.toggle", scopes: BOARD },
  { seq: "z o", command: "fold.open", scopes: BOARD },
  { seq: "z c", command: "fold.close", scopes: BOARD },
  { seq: "z R", command: "fold.openAll", scopes: BOARD },
  { seq: "z M", command: "fold.closeAll", scopes: BOARD },
  { seq: "H", command: "card.moveLeft", scopes: BOARD },
  { seq: "S-ArrowLeft", command: "card.moveLeft", scopes: BOARD },
  { seq: "L", command: "card.moveRight", scopes: BOARD },
  { seq: "S-ArrowRight", command: "card.moveRight", scopes: BOARD },
  { seq: "0", command: "card.priority", scopes: BOARD_MODAL },
  { seq: "1", command: "card.priority", scopes: BOARD_MODAL },
  { seq: "2", command: "card.priority", scopes: BOARD_MODAL },
  { seq: "3", command: "card.priority", scopes: BOARD_MODAL },
  { seq: "4", command: "card.priority", scopes: BOARD_MODAL },
  { seq: "m 1", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 2", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 3", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 4", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 5", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 6", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 7", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 8", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "m 9", command: "card.moveTo", scopes: BOARD_MODAL },
  { seq: "/", command: "search.focus", scopes: BOARD },
  { seq: `${MOD}p`, command: "bead.goto", scopes: [...VIEWS_MODAL, "graph", "goto"] },
  { seq: "f e", command: "filter.epic", scopes: BOARD },
  { seq: "f b", command: "filter.bucket", scopes: BOARD },
  { seq: "f t", command: "filter.type", scopes: BOARD },
  { seq: "f l", command: "filter.labels", scopes: BOARD },
  { seq: "f p", command: "filter.priority", scopes: BOARD },
  { seq: "f a", command: "filter.assignee", scopes: BOARD },
  { seq: "f E", command: "filter.thisEpic", scopes: ["board", "tree"] },
  { seq: "f B", command: "filter.thisBucket", scopes: BOARD },
  { seq: "f T", command: "filter.thisType", scopes: BOARD },
  { seq: "f P", command: "filter.thisPriority", scopes: BOARD },
  { seq: "f A", command: "filter.thisAssignee", scopes: BOARD },
  { seq: "f x", command: "filter.linked", scopes: BOARD },
  { seq: "f c", command: "filter.clear", scopes: BOARD },
  { seq: "ArrowDown", command: "modal.scrollDown", scopes: MODAL },
  { seq: "ArrowUp", command: "modal.scrollUp", scopes: MODAL },
  { seq: "C-d", command: "modal.halfDown", scopes: MODAL },
  { seq: "C-u", command: "modal.halfUp", scopes: MODAL },
  { seq: "PageDown", command: "modal.pageDown", scopes: MODAL },
  { seq: "PageUp", command: "modal.pageUp", scopes: MODAL },
  { seq: "g g", command: "modal.top", scopes: MODAL },
  { seq: "Home", command: "modal.top", scopes: MODAL },
  { seq: "G", command: "modal.bottom", scopes: MODAL },
  { seq: "End", command: "modal.bottom", scopes: MODAL },
  { seq: "]", command: "modal.nextSection", scopes: MODAL },
  { seq: "[", command: "modal.prevSection", scopes: MODAL },
  { seq: `${MOD}f`, command: "find.open", scopes: MODAL },
  // Shift with a modifier may report "g" or "G"; the find.next handler steps back when Shift is held.
  { seq: `${MOD}g`, command: "find.next", scopes: MODAL },
  { seq: `${MOD}G`, command: "find.prev", scopes: MODAL },
  { seq: "g b", command: "view.board", scopes: VIEWS },
  { seq: "g p", command: "view.bigPicture", scopes: VIEWS },
  { seq: "j", command: "tree.down", scopes: TREE },
  { seq: "ArrowDown", command: "tree.down", scopes: TREE },
  { seq: "k", command: "tree.up", scopes: TREE },
  { seq: "ArrowUp", command: "tree.up", scopes: TREE },
  { seq: "g g", command: "tree.first", scopes: TREE },
  { seq: "Home", command: "tree.first", scopes: TREE },
  { seq: "G", command: "tree.last", scopes: TREE },
  { seq: "End", command: "tree.last", scopes: TREE },
  { seq: "h", command: "tree.collapse", scopes: TREE },
  { seq: "ArrowLeft", command: "tree.collapse", scopes: TREE },
  { seq: "l", command: "tree.expand", scopes: TREE },
  { seq: "ArrowRight", command: "tree.expand", scopes: TREE },
  { seq: "Enter", command: "tree.open", scopes: TREE },
  { seq: "Space", command: "tree.open", scopes: TREE },
  { seq: "n", command: "tree.openNext", scopes: TREE },
  { seq: "r", command: "tree.graph", scopes: TREE },
  { seq: "z a", command: "tree.foldToggle", scopes: TREE },
  { seq: "z o", command: "tree.foldOpen", scopes: TREE },
  { seq: "z c", command: "tree.foldClose", scopes: TREE },
  { seq: "z R", command: "tree.foldOpenAll", scopes: TREE },
  { seq: "z M", command: "tree.foldCloseAll", scopes: TREE },
  { seq: "a", command: "attention.toggle", scopes: BIG_PICTURE },
  { seq: "w", command: "attention.switch", scopes: BIG_PICTURE },
  { seq: "j", command: "attention.down", scopes: ATTENTION },
  { seq: "ArrowDown", command: "attention.down", scopes: ATTENTION },
  { seq: "k", command: "attention.up", scopes: ATTENTION },
  { seq: "ArrowUp", command: "attention.up", scopes: ATTENTION },
  { seq: "h", command: "attention.left", scopes: ATTENTION },
  { seq: "ArrowLeft", command: "attention.left", scopes: ATTENTION },
  { seq: "l", command: "attention.right", scopes: ATTENTION },
  { seq: "ArrowRight", command: "attention.right", scopes: ATTENTION },
  { seq: "Enter", command: "attention.open", scopes: ATTENTION },
  { seq: "Space", command: "attention.open", scopes: ATTENTION },
  { seq: "r", command: "attention.graph", scopes: ATTENTION },
  { seq: "Escape", command: "attention.close", scopes: ATTENTION },
  { seq: "y y", command: "card.copyId", scopes: ATTENTION },
  { seq: "y x", command: "card.copyLink", scopes: ATTENTION },
  { seq: "S-Enter", command: "text.save", scopes: EDIT },
  { seq: "M-Enter", command: "text.save", scopes: EDIT },
  { seq: "C-Enter", command: "text.save", scopes: EDIT },
  { seq: "Escape", command: "text.cancel", scopes: EDIT },
  { seq: "j", command: "graph.down", scopes: GRAPH },
  { seq: "ArrowDown", command: "graph.down", scopes: GRAPH },
  { seq: "k", command: "graph.up", scopes: GRAPH },
  { seq: "ArrowUp", command: "graph.up", scopes: GRAPH },
  { seq: "h", command: "graph.left", scopes: GRAPH },
  { seq: "ArrowLeft", command: "graph.left", scopes: GRAPH },
  { seq: "l", command: "graph.right", scopes: GRAPH },
  { seq: "ArrowRight", command: "graph.right", scopes: GRAPH },
  { seq: "Enter", command: "graph.open", scopes: GRAPH },
  { seq: "Space", command: "graph.open", scopes: GRAPH },
  { seq: "c", command: "graph.centre", scopes: GRAPH },
  { seq: "e", command: "graph.epic", scopes: GRAPH },
  { seq: "u", command: "graph.scopeUp", scopes: GRAPH },
  { seq: "Backspace", command: "graph.scopeUp", scopes: GRAPH },
  { seq: "1", command: "graph.hops1", scopes: GRAPH },
  { seq: "2", command: "graph.hops2", scopes: GRAPH },
  { seq: "x", command: "graph.toggleClosed", scopes: GRAPH },
  { seq: "f", command: "graph.fit", scopes: GRAPH },
  { seq: "=", command: "graph.zoomIn", scopes: GRAPH },
  { seq: "+", command: "graph.zoomIn", scopes: GRAPH },
  { seq: "-", command: "graph.zoomOut", scopes: GRAPH },
  { seq: "Escape", command: "graph.close", scopes: GRAPH },
  { seq: "y y", command: "card.copyId", scopes: GRAPH },
  { seq: "y x", command: "card.copyLink", scopes: GRAPH },
  { seq: "K", command: "tooltip.show", scopes: [...VIEWS_MODAL, "graph"] },
  { seq: "t", command: "theme.menu", scopes: VIEWS },
  { seq: "T", command: "theme.scheme", scopes: VIEWS },
  { seq: ",", command: "settings.open", scopes: VIEWS },
  { seq: "?", command: "help.toggle", scopes: ALL },
  { seq: "a", command: "help.elsewhere", scopes: ["help"] },
];

/** Every sequence bound to a command, for the help dialog, each once (a command can bind the same keys in several scopes). */
export function sequencesFor(command: string, bindings: readonly Binding[] = BINDINGS): string[] {
  return [...new Set(bindings.filter((b) => b.command === command).map((b) => b.seq))];
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "↵",
  Space: "Space",
  Escape: "Esc",
};

const MODIFIER_NAMES: [string, string][] = [
  ["C-", "Ctrl"],
  ["A-", "Alt"],
  ["M-", "⌘"],
  ["S-", "Shift"],
];

/** How a sequence is shown to people, one entry per key cap: "S-ArrowLeft" -> ["Shift", "←"]; "g x" -> ["g", "x"]. */
export function keyCaps(seq: string): string[] {
  return seq.split(" ").flatMap((k) => {
    const mods: string[] = [];
    let base = k;
    for (const [prefix, name] of MODIFIER_NAMES) {
      if (base.length > 2 && base.startsWith(prefix)) {
        mods.push(name);
        base = base.slice(2);
      }
    }
    return [...mods, KEY_NAMES[base] ?? base];
  });
}

/** The first key bound to a command, as a tooltip shows it ("z a", "?", "Shift ←"), or null when it has none. */
export function shortcutHint(command: string, bindings: readonly Binding[] = BINDINGS): string | null {
  const seq = sequencesFor(command, bindings)[0];
  return seq === undefined ? null : keyCaps(seq).join(" ");
}

export interface HelpRow {
  command: string;
  /** Every scope any of the command's keys works in. */
  scopes: KeyScope[];
  label: string;
  /** Sequences bound to the command; for a range (priority, lane) the first and last key. */
  seqs: string[];
  range: boolean;
}

/** Commands bound to a run of number keys, shown in help as a range ("0 to 4"). */
const RANGE_COMMANDS: ReadonlySet<string> = new Set(["card.priority", "card.moveTo"]);

/** The help dialog's sections, in COMMAND_HELP order. */
export function helpGroups(
  bindings: readonly Binding[] = BINDINGS,
  help: readonly CommandHelp[] = COMMAND_HELP,
): [group: string, rows: HelpRow[]][] {
  const out: [string, HelpRow[]][] = [];
  for (const h of help) {
    const all = sequencesFor(h.command, bindings);
    if (all.length === 0) continue;
    const range = RANGE_COMMANDS.has(h.command);
    const scopes = [...new Set(bindings.filter((b) => b.command === h.command).flatMap((b) => b.scopes))];
    const row: HelpRow = {
      command: h.command,
      scopes,
      label: h.label,
      seqs: range ? [all[0] ?? "", all.at(-1) ?? ""] : all,
      range,
    };
    const group = out.find(([g]) => g === h.group);
    if (group) group[1].push(row);
    else out.push([h.group, [row]]);
  }
  return out;
}

/** A command working in every view (board, tree, drawer) is a global one; it is listed under "Everywhere" wherever it also works. */
const EVERYWHERE_SCOPES: readonly KeyScope[] = ["board", "tree", "attention"];

/** Where the help dialog was opened from. "help", "edit", "settings" and "goto" are not places a user opens it from, so they fall back to the board. */
export type HelpContext = Exclude<KeyScope, "help" | "edit" | "settings" | "goto">;

export const HELP_CONTEXT_TITLES: Record<HelpContext, string> = {
  board: "Board",
  tree: "Big Picture",
  attention: "Big Picture (drawer)",
  modal: "Bead",
  graph: "Dependency graph",
};

export interface HelpSections {
  context: HelpContext;
  /** Short name of the context, shown after the dialog title ("Keyboard shortcuts – Board"). */
  title: string;
  /** Groups of commands that work here but not everywhere, in COMMAND_HELP order. */
  here: [group: string, rows: HelpRow[]][];
  /** Commands that work in every view and dialog. */
  everywhere: HelpRow[];
  /** Groups of commands that only work in other contexts; shown dimmed. */
  elsewhere: [group: string, rows: HelpRow[]][];
}

export function isEverywhere(row: Pick<HelpRow, "scopes">): boolean {
  return EVERYWHERE_SCOPES.every((s) => row.scopes.includes(s));
}

/** The help dialog's content led by `scope`: its own commands first, then the everywhere ones, then everything else. */
export function helpSections(
  scope: KeyScope = "board",
  bindings: readonly Binding[] = BINDINGS,
  help: readonly CommandHelp[] = COMMAND_HELP,
): HelpSections {
  const context: HelpContext =
    scope === "help" || scope === "edit" || scope === "settings" || scope === "goto" ? "board" : scope;
  const everywhere: HelpRow[] = [];
  const here: [string, HelpRow[]][] = [];
  const elsewhere: [string, HelpRow[]][] = [];
  const push = (list: [string, HelpRow[]][], group: string, row: HelpRow) => {
    const g = list.find(([n]) => n === group);
    if (g) g[1].push(row);
    else list.push([group, [row]]);
  };
  for (const [group, rows] of helpGroups(bindings, help)) {
    for (const row of rows) {
      // Keys that only work inside the help dialog are shown where they act (the Elsewhere toggle), not as a row.
      if (row.scopes.every((s) => s === "help")) continue;
      if (isEverywhere(row) && row.scopes.includes(context)) everywhere.push(row);
      else if (row.scopes.includes(context)) push(here, group, row);
      else push(elsewhere, group, row);
    }
  }
  return { context, title: HELP_CONTEXT_TITLES[context], here, everywhere, elsewhere };
}

/**
 * Whether a key press is the platform's Print shortcut (Cmd+P on Apple platforms, Ctrl+P elsewhere), which
 * the app takes for "go to bead": Shell cancels it before the browser can print.
 */
export function isPrintKey(e: KeyLike, mod: "M-" | "C-" = MOD): boolean {
  return (mod === "M-" ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "p";
}

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn", "FnLock", "Hyper", "Super", "OS"]);

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** The key name for an event (see the module comment), or null for a bare modifier press. */
export function normalizeKey(e: KeyLike): string | null {
  if (MODIFIER_KEYS.has(e.key) || e.key === "Dead" || e.key === "Unidentified") return null;
  const key = e.key === " " ? "Space" : e.key;
  const named = key.length > 1;
  return (
    (e.ctrlKey ? "C-" : "") + (e.altKey ? "A-" : "") + (e.metaKey ? "M-" : "") + (named && e.shiftKey ? "S-" : "") + key
  );
}

export type FeedResult = { kind: "command"; command: string; seq: string } | { kind: "pending" } | { kind: "none" };

/**
 * Turns single keys into commands, holding a prefix ("g") until the next key
 * or until `timeoutMs` passes. An exact match fires at once; a key that ends
 * a dead prefix is tried again on its own (so "g j" still moves down).
 */
export class KeySequencer {
  #buffer: string[] = [];
  #last = 0;

  constructor(
    private readonly bindings: readonly Binding[] = BINDINGS,
    private readonly timeoutMs = 900,
  ) {}

  get pending(): string {
    return this.#buffer.join(" ");
  }

  reset(): void {
    this.#buffer = [];
  }

  feed(key: string, scope: KeyScope, now: number): FeedResult {
    if (this.#buffer.length > 0 && now - this.#last > this.timeoutMs) this.#buffer = [];
    this.#last = now;
    const active = this.bindings.filter((b) => b.scopes.includes(scope));
    const tryKeys = (keys: string[]): FeedResult => {
      const seq = keys.join(" ");
      const exact = active.find((b) => b.seq === seq);
      if (exact) {
        this.#buffer = [];
        return { kind: "command", command: exact.command, seq };
      }
      if (active.some((b) => b.seq.startsWith(seq + " "))) {
        this.#buffer = keys;
        return { kind: "pending" };
      }
      this.#buffer = [];
      return { kind: "none" };
    };
    if (this.#buffer.length === 0) return tryKeys([key]);
    const r = tryKeys([...this.#buffer, key]);
    return r.kind === "none" ? tryKeys([key]) : r;
  }
}
