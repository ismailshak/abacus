import { describe, expect, test } from "bun:test";
import { BINDINGS, COMMAND_HELP, type Binding } from "../src/ui/lib/keys.ts";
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

function commands(spec: MenuSpec): CommandEntry[] {
  return spec.flatMap((e): CommandEntry[] =>
    e.kind === "command" ? [e] : e.kind === "submenu" ? commands(e.items) : [],
  );
}

const ids = (spec: MenuSpec) => commands(spec).map((c) => c.command);
const submenuOf = (spec: MenuSpec, command: string) =>
  spec.find((e) => e.kind === "submenu" && commands(e.items).some((c) => c.command === command));

describe("menu items", () => {
  test("an item takes its label from the command's menuLabel, else its help label, else the id", () => {
    const withMenu = COMMAND_HELP.find((h) => h.menuLabel !== undefined);
    const without = COMMAND_HELP.find((h) => h.menuLabel === undefined);
    expect(withMenu && menuLabel(withMenu.command)).toBe(withMenu?.menuLabel);
    expect(without && menuLabel(without.command)).toBe(without?.label);
    expect(menuLabel("no.such")).toBe("no.such");
  });

  const fix: Binding[] = [
    { seq: "a", command: "x.do", scopes: ["board"] },
    { seq: "b", command: "x.do", scopes: ["board"] },
    { seq: "C-c", command: "x.do", scopes: ["tree"] },
  ];
  const fixCtx: MenuContext = { can: () => true, bindings: fix };

  test("an item uses the command's first sequence in the scope, shown as key caps", () => {
    expect(commandItem("x.do", "board", fixCtx)).toMatchObject({ command: "x.do", seq: "a", key: "a" });
    expect(commandItem("x.do", "tree", fixCtx)).toMatchObject({ seq: "C-c", key: "Ctrl c" });
  });

  test("an explicit sequence must be bound in the scope", () => {
    expect(commandItem("x.do", "board", fixCtx, { seq: "b" })?.seq).toBe("b");
    expect(commandItem("x.do", "board", fixCtx, { seq: "C-c" })).toBeNull();
    expect(commandItem("x.do", "board", fixCtx, { seq: "zz" })).toBeNull();
  });

  test("a command not bound in the scope, or that would not run, has no item", () => {
    expect(commandItem("x.do", "modal", fixCtx)).toBeNull();
    expect(commandItem("x.do", "board", { can: () => false, bindings: fix })).toBeNull();
    const asked: string[] = [];
    commandItem("x.do", "board", { can: (c, s) => (asked.push(`${c} ${s}`), true), bindings: fix }, { seq: "b" });
    expect(asked).toEqual(["x.do b"]);
  });

  test("the item text carries the keys, since native menus cannot show key sequences", () => {
    const item = commandItem("x.do", "board", fixCtx, { label: "Do it" });
    expect(item && menuText(item)).toBe(`Do it  (${item?.key})`);
  });

  test("tidy drops missing items, empty runs of separators, and separators at the ends", () => {
    const sep: MenuEntry = { kind: "separator" };
    const a = commandItem("x.do", "board", fixCtx);
    const b = commandItem("x.do", "board", fixCtx, { seq: "b" });
    expect(tidy([sep, a, null, sep, sep, null, b, sep])).toEqual([a, sep, b] as MenuEntry[]);
    expect(tidy([sep, null, sep])).toEqual([]);
  });
});

describe("menus by target", () => {
  test("a card offers a lane item per lane and a priority item per priority, checking the current ones", () => {
    const spec = menuFor({ kind: "card", bead }, all);
    const moves = commands((submenuOf(spec, "card.moveTo") as { items: MenuSpec }).items);
    expect(moves).toHaveLength(bead.lanes.length);
    expect(moves.map((m) => m.checked)).toEqual(bead.lanes.map((_, i) => i === bead.lane));
    const prios = commands((submenuOf(spec, "card.priority") as { items: MenuSpec }).items);
    expect(prios.filter((p) => p.checked)).toHaveLength(1);
    expect(prios.findIndex((p) => p.checked)).toBe(bead.priority);
    expect(ids(spec)).toEqual(expect.arrayContaining(["card.open", "card.edit", "card.copyId", "card.delete"]));
  });

  test("a card with no external link leaves that item out", () => {
    expect(ids(menuFor({ kind: "card", bead }, all))).toContain("card.link");
    const spec = menuFor({ kind: "card", bead: { ...bead, hasLink: false } }, all);
    expect(ids(spec)).not.toContain("card.link");
  });

  test("lanes past the ninth have no key, so no item", () => {
    const lanes = Array.from({ length: 11 }, (_, i) => `L${i + 1}`);
    const spec = menuFor({ kind: "card", bead: { ...bead, lanes } }, all);
    expect(commands(spec).filter((c) => c.command === "card.moveTo")).toHaveLength(9);
  });

  test("a group header folds or unfolds, then has its parent's card items", () => {
    const folded = ids(menuFor({ kind: "header", folded: true, bead }, all));
    expect(folded).toContain("fold.open");
    expect(folded).not.toContain("fold.close");
    expect(folded).toContain("card.delete");
    const open = ids(menuFor({ kind: "header", folded: false, bead: null }, all));
    expect(open).toContain("fold.close");
    expect(open).not.toContain("fold.open");
    expect(open).not.toContain("card.delete");
  });

  test("a lane folds its groups and clears the filter, when there is any of either", () => {
    const both = ids(menuFor({ kind: "lane", hasGroups: true, filtering: true }, all));
    expect(both).toContain("fold.openAll");
    expect(both).toContain("filter.clear");
    expect(ids(menuFor({ kind: "lane", hasGroups: true, filtering: false }, all))).not.toContain("filter.clear");
    expect(ids(menuFor({ kind: "lane", hasGroups: false, filtering: true }, all))).not.toContain("fold.openAll");
    expect(menuFor({ kind: "lane", hasGroups: false, filtering: false }, all)).toEqual([]);
    expect(ids(menuFor({ kind: "board", filtering: true }, all))).toContain("filter.clear");
    expect(menuFor({ kind: "board", filtering: false }, all)).toEqual([]);
  });

  test("a foldable tree row offers fold or unfold by state; a row that cannot fold offers neither", () => {
    const row = (o: Partial<Extract<MenuTarget, { kind: "tree" }>>) =>
      ids(menuFor({ kind: "tree", row: "epic", foldable: true, folded: false, hasNext: false, ...o }, all));
    expect(row({})).toContain("tree.foldClose");
    expect(row({})).not.toContain("tree.foldOpen");
    expect(row({ folded: true })).toContain("tree.foldOpen");
    expect(row({ folded: true })).not.toContain("tree.foldClose");
    expect(row({ foldable: false })).not.toContain("tree.foldClose");
    expect(row({ foldable: false })).not.toContain("tree.foldOpen");
  });

  test("an epic row opens the next ready bead only when there is one; a bucket row only folds", () => {
    const epic = (hasNext: boolean) =>
      ids(menuFor({ kind: "tree", row: "epic", foldable: true, folded: false, hasNext }, all));
    expect(epic(true)).toContain("tree.openNext");
    expect(epic(false)).not.toContain("tree.openNext");
    const bucket = ids(menuFor({ kind: "tree", row: "bucket", foldable: true, folded: true, hasNext: false }, all));
    expect(bucket).not.toContain("tree.open");
    expect(bucket).not.toContain("filter.thisEpic");
  });

  test("a graph node on the root has no centre or epic item", () => {
    const node = ids(menuFor({ kind: "graph-node", isRoot: false, hasEpic: true }, all));
    expect(node).toContain("graph.centre");
    expect(node).toContain("graph.epic");
    const root = ids(menuFor({ kind: "graph-node", isRoot: true, hasEpic: false }, all));
    expect(root).not.toContain("graph.centre");
    expect(root).not.toContain("graph.epic");
    expect(ids(menuFor({ kind: "graph-node", isRoot: false, hasEpic: false }, all))).not.toContain("graph.epic");
  });

  test("the graph background around a bead checks the current hop count and the closed toggle", () => {
    const spec = menuFor({ kind: "graph", hops: 2, showClosed: false, canScopeUp: true }, all);
    const cmds = commands(spec);
    expect(cmds.find((c) => c.command === "graph.hops1")?.checked).toBe(false);
    expect(cmds.find((c) => c.command === "graph.hops2")?.checked).toBe(true);
    expect(cmds.find((c) => c.command === "graph.toggleClosed")?.checked).toBe(false);
    expect(ids(spec)).toContain("graph.scopeUp");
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
    expect(submenuOf(spec, "card.priority")).toBeUndefined();
    expect(submenuOf(spec, "card.moveTo")).toBeDefined();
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
  test("offers to fold its group; a card outside a group does not", () => {
    expect(ids(menuFor({ kind: "card", bead, inGroup: true }, all))).toContain("fold.close");
    expect(ids(menuFor({ kind: "card", bead, inGroup: false }, all))).not.toContain("fold.close");
  });
});

describe("the menu bar", () => {
  const bar = menuBar();
  const section = (menu: string) => commands(bar.find((s) => s.menu === menu)?.items ?? []);

  test("adds the commands that need no target to the standard menus, at the right edge", () => {
    expect(bar.map((s) => `${s.menu} ${s.at}`)).toEqual(["Edit end", "View start", "Help start"]);
    expect(section("Edit").map((c) => c.command)).toContain("card.undo");
    expect(section("View").map((c) => c.command)).toEqual(
      expect.arrayContaining(["view.board", "view.bigPicture", "bead.goto", "search.focus", "theme.menu"]),
    );
    expect(section("Help").map((c) => c.command)).toContain("help.toggle");
  });

  test("an item is omitted when its command has no key", () => {
    expect(menuBar([]).flatMap((s) => s.items)).toEqual([]);
  });

  test("lists every item whatever the scope, and shows its keys in the label", () => {
    const help = commands(bar.flatMap((s) => s.items)).find((c) => c.command === "help.toggle");
    expect(help && menuText(help)).toBe(`${help?.label}  (${help?.key})`);
  });

  test("an item is enabled where its keys work", () => {
    const bindings: Binding[] = [{ seq: "x", command: "view.board", scopes: ["board", "tree"] }];
    const entry = commandItem("view.board", "board", { can: () => true, bindings }) as CommandEntry;
    expect(barEnabled(entry, "tree", bindings)).toBe(true);
    expect(barEnabled(entry, "modal", bindings)).toBe(false);
    expect(barEnabled(entry, null, bindings)).toBe(false);
  });

  test("with the go-to box open only its own item is enabled", () => {
    const items = commands(menuBar().flatMap((s) => s.items));
    expect(items.filter((c) => barEnabled(c, "goto")).map((c) => c.command)).toEqual(["bead.goto"]);
  });
});
