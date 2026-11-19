import { describe, expect, test } from "bun:test";
import { BINDINGS } from "../src/ui/lib/keys.ts";
import {
  barEnabled,
  commandItem,
  menuBar,
  menuFor,
  menuLabel,
  menuText,
  scopeFor,
  tidy,
  type BeadFacts,
  type CommandEntry,
  type MenuContext,
  type MenuEntry,
  type MenuSpec,
  type MenuTarget,
} from "../src/ui/lib/menu-spec.ts";

/** Everything runs: the menu shows every item that is bound in the target's scope. */
const all: MenuContext = { can: () => true };

const bead: BeadFacts = { lanes: ["Ready", "In progress", "Review", "Done"], lane: 1, priority: 2, hasLink: true };

/** A menu as text, one line per entry: "label|key" for commands ("[x]" when checked), "-" for separators. */
function lines(spec: MenuSpec, indent = ""): string[] {
  return spec.flatMap((e): string[] => {
    if (e.kind === "separator") return [`${indent}-`];
    if (e.kind === "submenu") return [`${indent}${e.label} >`, ...lines(e.items, indent + "  ")];
    const mark = e.checked === undefined ? "" : e.checked ? "[x] " : "[ ] ";
    return [`${indent}${mark}${e.label}|${e.key}`];
  });
}

function commands(spec: MenuSpec): CommandEntry[] {
  return spec.flatMap((e): CommandEntry[] =>
    e.kind === "command" ? [e] : e.kind === "submenu" ? commands(e.items) : [],
  );
}

describe("menu items", () => {
  test("an item takes its label from COMMAND_HELP's menuLabel, else its help label", () => {
    expect(menuLabel("card.copyId")).toBe("Copy ID");
    expect(menuLabel("card.edit")).toBe("Edit description");
    expect(menuLabel("no.such")).toBe("no.such");
  });

  test("an item uses the command's first sequence in the scope, shown as key caps", () => {
    expect(commandItem("card.open", "board", all)).toEqual({
      kind: "command",
      command: "card.open",
      seq: "Enter",
      label: "Open bead",
      key: "↵",
    });
    expect(commandItem("card.delete", "board", all)?.seq).toBe("d d");
  });

  test("an explicit sequence must be bound in the scope", () => {
    expect(commandItem("card.moveTo", "board", all, { seq: "m 3" })?.seq).toBe("m 3");
    expect(commandItem("card.moveTo", "board", all, { seq: "m 0" })).toBeNull();
    expect(commandItem("card.priority", "graph", all, { seq: "2" })).toBeNull();
  });

  test("a command not bound in the scope, or that would not run, has no item", () => {
    expect(commandItem("card.edit", "attention", all)).toBeNull();
    expect(commandItem("card.open", "board", { can: () => false })).toBeNull();
    const asked: string[] = [];
    commandItem("card.priority", "board", { can: (c, s) => (asked.push(`${c} ${s}`), true) }, { seq: "4" });
    expect(asked).toEqual(["card.priority 4"]);
  });

  test("the item text carries the keys, since native menus cannot show key sequences", () => {
    const item = commandItem("card.copyId", "board", all);
    expect(item && menuText(item)).toBe("Copy ID  (y y)");
  });

  test("tidy drops missing items, empty runs of separators, and separators at the ends", () => {
    const sep: MenuEntry = { kind: "separator" };
    const a = commandItem("card.open", "board", all);
    const b = commandItem("card.edit", "board", all);
    expect(tidy([sep, a, null, sep, sep, null, b, sep])).toEqual([a, sep, b] as MenuEntry[]);
    expect(tidy([sep, null, sep])).toEqual([]);
  });
});

describe("menus by target", () => {
  test("a card", () => {
    expect(lines(menuFor({ kind: "card", bead }, all))).toEqual([
      "Open bead|↵",
      "Open external link|g x",
      "Show dependency graph|r",
      "Edit description|e",
      "-",
      "Move to lane >",
      "  [ ] Ready|m 1",
      "  [x] In progress|m 2",
      "  [ ] Review|m 3",
      "  [ ] Done|m 4",
      "Priority >",
      "  [ ] P0|0",
      "  [ ] P1|1",
      "  [x] P2|2",
      "  [ ] P3|3",
      "  [ ] P4|4",
      "-",
      "Copy ID|y y",
      "Copy link|y x",
      "-",
      "Delete…|d d",
    ]);
  });

  test("a card with no external link leaves that item out", () => {
    const spec = menuFor({ kind: "card", bead: { ...bead, hasLink: false } }, all);
    expect(commands(spec).map((c) => c.command)).not.toContain("card.link");
  });

  test("lanes past the ninth have no key, so no item", () => {
    const lanes = Array.from({ length: 11 }, (_, i) => `L${i + 1}`);
    const spec = menuFor({ kind: "card", bead: { ...bead, lanes } }, all);
    const moves = commands(spec).filter((c) => c.command === "card.moveTo");
    expect(moves.map((c) => c.seq)).toEqual(["m 1", "m 2", "m 3", "m 4", "m 5", "m 6", "m 7", "m 8", "m 9"]);
  });

  test("card commands are dispatched with the sequences their keys produce", () => {
    const spec = menuFor({ kind: "card", bead }, all);
    const seqs = commands(spec).map((c) => `${c.command} ${c.seq}`);
    expect(seqs).toContain("card.delete d d");
    expect(seqs).toContain("card.priority 0");
    expect(seqs).toContain("card.moveTo m 4");
  });

  test("a group header folds or unfolds, then has its parent's card items", () => {
    const folded = lines(menuFor({ kind: "header", folded: true, bead }, all));
    expect(folded.slice(0, 4)).toEqual(["Unfold|z o", "Unfold all in lane|z R", "Fold all in lane|z M", "-"]);
    expect(folded).toContain("Delete…|d d");
    const open = lines(menuFor({ kind: "header", folded: false, bead: null }, all));
    expect(open).toEqual(["Fold|z c", "Unfold all in lane|z R", "Fold all in lane|z M"]);
  });

  test("a lane folds its groups and clears the filter, when there is any of either", () => {
    expect(lines(menuFor({ kind: "lane", hasGroups: true, filtering: true }, all))).toEqual([
      "Unfold all in lane|z R",
      "Fold all in lane|z M",
      "-",
      "Clear search and filters|f c",
    ]);
    expect(menuFor({ kind: "lane", hasGroups: false, filtering: false }, all)).toEqual([]);
    expect(lines(menuFor({ kind: "board", filtering: true }, all))).toEqual(["Clear search and filters|f c"]);
    expect(menuFor({ kind: "board", filtering: false }, all)).toEqual([]);
  });

  test("an epic row in the tree", () => {
    const t: MenuTarget = { kind: "tree", row: "epic", foldable: true, folded: false, hasNext: true };
    expect(lines(menuFor(t, all))).toEqual([
      "Open epic|↵",
      "Open next ready bead|n",
      "Show epic's graph|r",
      "-",
      "Fold|z c",
      "Unfold all|z R",
      "Fold all|z M",
      "-",
      "Filter board to this epic|f E",
    ]);
  });

  test("a bucket row only folds; an epic with nothing ready has no next item", () => {
    const bucket: MenuTarget = { kind: "tree", row: "bucket", foldable: true, folded: true, hasNext: false };
    expect(lines(menuFor(bucket, all))).toEqual(["Unfold|z o", "Unfold all|z R", "Fold all|z M"]);
    const epic: MenuTarget = { kind: "tree", row: "epic", foldable: false, folded: false, hasNext: false };
    const cmds = commands(menuFor(epic, all)).map((c) => c.command);
    expect(cmds).not.toContain("tree.openNext");
    expect(cmds).not.toContain("tree.foldClose");
  });

  test("an attention row", () => {
    expect(lines(menuFor({ kind: "attention" }, all))).toEqual([
      "Open bead|↵",
      "Show dependency graph|r",
      "-",
      "Copy ID|y y",
      "Copy link|y x",
    ]);
  });

  test("a graph node", () => {
    expect(lines(menuFor({ kind: "graph-node", isRoot: false, hasEpic: true }, all))).toEqual([
      "Open bead|↵",
      "Centre on this bead|c",
      "Go to its epic|e",
      "-",
      "Copy ID|y y",
      "Copy link|y x",
    ]);
    const root = commands(menuFor({ kind: "graph-node", isRoot: true, hasEpic: false }, all)).map((c) => c.command);
    expect(root).toEqual(["graph.open", "card.copyId", "card.copyLink"]);
  });

  test("the graph background, around a bead", () => {
    const t: MenuTarget = { kind: "graph", hops: 2, showClosed: false, canScopeUp: true };
    expect(lines(menuFor(t, all))).toEqual([
      "Fit|f",
      "Zoom in|=",
      "Zoom out|-",
      "-",
      "[ ] Show closed beads|x",
      "[ ] Around a bead: 1 hop|1",
      "[x] Around a bead: 2 hops|2",
      "-",
      "Up a scope|u",
      "Close graph|Esc",
    ]);
  });

  test("the graph background of an epic has no hops, and no Up a scope at the top", () => {
    const t: MenuTarget = { kind: "graph", hops: null, showClosed: true, canScopeUp: false };
    const cmds = commands(menuFor(t, all));
    expect(cmds.map((c) => c.command)).not.toContain("graph.hops1");
    expect(cmds.map((c) => c.command)).not.toContain("graph.scopeUp");
    expect(cmds.find((c) => c.command === "graph.toggleClosed")?.checked).toBe(true);
  });

  test("items that would not run are left out, and an empty submenu with them", () => {
    const ctx: MenuContext = { can: (c) => !c.startsWith("card.priority") };
    const spec = menuFor({ kind: "card", bead }, ctx);
    expect(spec.some((e) => e.kind === "submenu" && e.label === "Priority")).toBe(false);
    expect(menuFor({ kind: "attention" }, { can: () => false })).toEqual([]);
  });

  test("every item is bound to its sequence in the target's scope", () => {
    const targets: MenuTarget[] = [
      { kind: "card", bead },
      { kind: "header", folded: true, bead },
      { kind: "lane", hasGroups: true, filtering: true },
      { kind: "board", filtering: true },
      { kind: "attention" },
      { kind: "tree", row: "epic", foldable: true, folded: true, hasNext: true },
      { kind: "graph-node", isRoot: false, hasEpic: true },
      { kind: "graph", hops: 1, showClosed: true, canScopeUp: true },
    ];
    for (const t of targets) {
      const scope = scopeFor(t);
      for (const c of commands(menuFor(t, all)))
        expect(BINDINGS.some((b) => b.command === c.command && b.seq === c.seq && b.scopes.includes(scope))).toBe(true);
    }
  });
});

describe("a subtask card", () => {
  test("folds the group it is in, between the move items and the copy items", () => {
    const spec = lines(menuFor({ kind: "card", bead, inGroup: true }, all));
    const at = spec.indexOf("Fold group|z c");
    expect(at).toBeGreaterThan(0);
    expect(spec.slice(at - 1, at + 3)).toEqual(["-", "Fold group|z c", "-", "Copy ID|y y"]);
  });

  test("a card outside a group has no fold item", () => {
    const spec = menuFor({ kind: "card", bead, inGroup: false }, all);
    expect(commands(spec).map((c) => c.command)).not.toContain("fold.close");
  });
});

describe("the menu bar", () => {
  const bar = menuBar();
  const section = (menu: string) => lines(bar.find((s) => s.menu === menu)?.items ?? []);

  test("adds the commands that need no target to the standard menus", () => {
    expect(bar.map((s) => `${s.menu} ${s.at}`)).toEqual(["Edit end", "View start", "Help start"]);
    expect(section("Edit")).toEqual(["Undo delete|u"]);
    expect(section("View")).toEqual([
      "Board|g b",
      "Big Picture|g p",
      "-",
      "Search beads|/",
      "Clear search and filters|f c",
      "-",
      "Choose theme…|t",
      "Cycle light, dark, system|T",
    ]);
    expect(section("Help")).toEqual(["Keyboard shortcuts|?"]);
  });

  test("lists every item whatever the scope, and shows its keys in the label", () => {
    const help = commands(bar.flatMap((s) => s.items)).find((c) => c.command === "help.toggle");
    expect(help && menuText(help)).toBe("Keyboard shortcuts  (?)");
  });

  test("an item is enabled where its keys work", () => {
    const item = (command: string) => commands(bar.flatMap((s) => s.items)).find((c) => c.command === command)!;
    expect(barEnabled(item("view.board"), "tree")).toBe(true);
    expect(barEnabled(item("view.board"), "modal")).toBe(false);
    expect(barEnabled(item("search.focus"), "tree")).toBe(false);
    expect(barEnabled(item("card.undo"), "modal")).toBe(true);
    expect(barEnabled(item("help.toggle"), "graph")).toBe(true);
    expect(barEnabled(item("help.toggle"), null)).toBe(false);
  });
});
