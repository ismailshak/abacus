import { describe, expect, test } from "bun:test";
import {
  BINDINGS,
  COMMAND_HELP,
  helpGroups,
  helpSections,
  keyCaps,
  KeySequencer,
  normalizeKey,
  shortcutHint,
  type Binding,
  type KeyScope,
} from "../src/ui/lib/keys.ts";

const key = (
  k: string,
  mods: Partial<{ ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey: boolean }> = {},
) => normalizeKey({ key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...mods });

describe("normalizeKey", () => {
  test("printable keys keep their character; shift is already in it", () => {
    expect(key("j")).toBe("j");
    expect(key("G", { shiftKey: true })).toBe("G");
    expect(key("?", { shiftKey: true })).toBe("?");
    expect(key(" ")).toBe("Space");
  });

  test("named keys and modifiers get prefixes", () => {
    expect(key("ArrowLeft", { shiftKey: true })).toBe("S-ArrowLeft");
    expect(key("k", { ctrlKey: true })).toBe("C-k");
    expect(key("Enter", { metaKey: true })).toBe("M-Enter");
  });

  test("bare modifiers are ignored", () => {
    expect(key("Shift", { shiftKey: true })).toBeNull();
    expect(key("Meta", { metaKey: true })).toBeNull();
  });
});

describe("KeySequencer", () => {
  test("single keys fire at once", () => {
    const s = new KeySequencer();
    expect(s.feed("j", "board", 0)).toEqual({ kind: "command", command: "focus.down", seq: "j" });
    expect(s.feed("L", "board", 10)).toEqual({ kind: "command", command: "card.moveRight", seq: "L" });
  });

  test("g waits for the next key: gg and gx", () => {
    const s = new KeySequencer();
    expect(s.feed("g", "board", 0)).toEqual({ kind: "pending" });
    expect(s.pending).toBe("g");
    expect(s.feed("g", "board", 100)).toEqual({ kind: "command", command: "focus.first", seq: "g g" });
    expect(s.feed("g", "board", 200)).toEqual({ kind: "pending" });
    expect(s.feed("x", "board", 300)).toEqual({ kind: "command", command: "card.link", seq: "g x" });
  });

  test("a prefix times out", () => {
    const s = new KeySequencer(BINDINGS, 900);
    s.feed("g", "board", 0);
    expect(s.feed("x", "board", 1000)).toEqual({ kind: "none" });
  });

  test("a key ending a dead prefix is tried on its own", () => {
    const s = new KeySequencer();
    s.feed("g", "board", 0);
    expect(s.feed("j", "board", 50)).toEqual({ kind: "command", command: "focus.down", seq: "j" });
    expect(s.pending).toBe("");
  });

  test("scopes limit bindings", () => {
    const s = new KeySequencer();
    expect(s.feed("Enter", "modal", 0)).toEqual({ kind: "none" });
    expect(s.feed("j", "modal", 0)).toMatchObject({ command: "focus.down" });
    expect(s.feed("j", "help", 0)).toEqual({ kind: "none" });
    expect(s.feed("?", "help", 0)).toMatchObject({ command: "help.toggle" });
  });

  test("new bindings extend the map, including longer sequences", () => {
    const extra: Binding[] = [...BINDINGS, { seq: "x x", command: "card.extra", scopes: ["modal"] }];
    const s = new KeySequencer(extra);
    expect(s.feed("x", "modal", 0)).toEqual({ kind: "pending" });
    expect(s.feed("x", "modal", 10)).toMatchObject({ command: "card.extra" });
    expect(s.feed("x", "board", 20)).toEqual({ kind: "none" });
  });
});

describe("keymap", () => {
  test("every drag has a keyboard equivalent", () => {
    const commands = new Set(BINDINGS.filter((b) => b.scopes.includes("board")).map((b) => b.command));
    expect(commands.has("card.moveLeft")).toBe(true);
    expect(commands.has("card.moveRight")).toBe(true);
  });

  test("no sequence is bound twice in one scope", () => {
    const seen = new Set<string>();
    for (const b of BINDINGS)
      for (const scope of b.scopes) {
        const k = `${scope}:${b.seq}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
  });

  test("help lists the priority keys as a range", () => {
    const card = helpGroups().find(([g]) => g === "Card")?.[1];
    expect(card?.find((r) => r.range && r.seqs[0] === "0")).toMatchObject({
      label: "Set priority P0 to P4",
      seqs: ["0", "4"],
      range: true,
    });
  });
});

describe("bead modal bindings", () => {
  test("e, dd and u work on the board and in the modal; o only in the modal", () => {
    for (const scope of ["board", "modal"] as const) {
      const s = new KeySequencer(BINDINGS);
      expect(s.feed("e", scope, 0)).toMatchObject({ command: "card.edit" });
      expect(s.feed("u", scope, 10)).toMatchObject({ command: "card.undo" });
      expect(s.feed("M-z", scope, 15)).toMatchObject({ command: "card.undo" });
      expect(s.feed("d", scope, 20)).toEqual({ kind: "pending" });
      expect(s.feed("d", scope, 30)).toMatchObject({ command: "card.delete" });
    }
    expect(new KeySequencer(BINDINGS).feed("o", "modal", 0)).toMatchObject({ command: "card.link" });
    expect(new KeySequencer(BINDINGS).feed("o", "board", 0)).toEqual({ kind: "none" });
  });
});

describe("fold bindings", () => {
  test("z is a prefix, not undo: z a/o/c/R/M fold on the board only", () => {
    const want: [string, string][] = [
      ["a", "fold.toggle"],
      ["o", "fold.open"],
      ["c", "fold.close"],
      ["R", "fold.openAll"],
      ["M", "fold.closeAll"],
    ];
    for (const [key, command] of want) {
      const s = new KeySequencer(BINDINGS);
      expect(s.feed("z", "board", 0)).toEqual({ kind: "pending" });
      expect(s.feed(key, "board", 10)).toMatchObject({ command });
      const m = new KeySequencer(BINDINGS);
      expect(m.feed("z", "modal", 0)).toEqual({ kind: "none" });
    }
    expect(BINDINGS.some((b) => b.seq === "z")).toBe(false);
  });

  test("help lists the fold keys and u for undo", () => {
    const groups = helpGroups();
    const subtasks = groups.find(([g]) => g === "Subtasks")?.[1];
    expect(subtasks?.map((r) => r.seqs)).toEqual([["z a"], ["z o"], ["z c"], ["z R"], ["z M"]]);
    const undo = groups.find(([g]) => g === "Card")?.[1].find((r) => r.label === "Undo a delete");
    expect(undo?.seqs).toEqual(["u", "M-z"]);
  });
});

describe("search and filter bindings", () => {
  test("/ and the f sequences work on the board only", () => {
    const want: [string[], string][] = [
      [["/"], "search.focus"],
      [["f", "e"], "filter.epic"],
      [["f", "b"], "filter.bucket"],
      [["f", "l"], "filter.labels"],
      [["f", "p"], "filter.priority"],
      [["f", "a"], "filter.assignee"],
      [["f", "x"], "filter.linked"],
      [["f", "c"], "filter.clear"],
    ];
    for (const [keys, command] of want) {
      const s = new KeySequencer(BINDINGS);
      const last = keys.map((k, i) => s.feed(k, "board", i * 10)).at(-1);
      expect(last).toMatchObject({ kind: "command", command });
      expect(new KeySequencer(BINDINGS).feed(keys[0] ?? "", "modal", 0)).toEqual({ kind: "none" });
    }
  });

  test("help has a Search and filter group", () => {
    const rows = helpGroups().find(([g]) => g === "Search and filter")?.[1];
    expect(rows?.map((r) => r.seqs[0])).toEqual([
      "/",
      "f e",
      "f b",
      "f t",
      "f l",
      "f p",
      "f a",
      "f E",
      "f B",
      "f T",
      "f P",
      "f A",
      "f x",
      "f c",
    ]);
  });
});

describe("text edit bindings", () => {
  test("Shift+Enter saves an open edit, listed in the help dialog but never fired by the sequencer", () => {
    const edit = BINDINGS.filter((b) => b.scopes.includes("edit"));
    expect(edit.map((b) => b.seq)).toEqual(expect.arrayContaining(["S-Enter", "M-Enter", "C-Enter", "Escape"]));
    for (const scope of ["board", "modal", "help"] as const)
      expect(new KeySequencer(BINDINGS).feed("S-Enter", scope, 0)).toEqual({ kind: "none" });
    const group = helpGroups().find(([g]) => g === "Editing text");
    expect(group?.[1].find((r) => r.label === "Save the open edit")?.seqs).toContain("S-Enter");
  });
});

describe("bead modal scrolling", () => {
  test("arrows, paging and Ctrl-d/u scroll in the modal; the arrows still move cards on the board", () => {
    const feed = (key: string, scope: "board" | "modal") => new KeySequencer(BINDINGS).feed(key, scope, 0);
    expect(feed("ArrowDown", "modal")).toMatchObject({ command: "modal.scrollDown" });
    expect(feed("ArrowUp", "modal")).toMatchObject({ command: "modal.scrollUp" });
    expect(feed("PageDown", "modal")).toMatchObject({ command: "modal.pageDown" });
    expect(feed("PageUp", "modal")).toMatchObject({ command: "modal.pageUp" });
    expect(feed("C-d", "modal")).toMatchObject({ command: "modal.halfDown" });
    expect(feed("C-u", "modal")).toMatchObject({ command: "modal.halfUp" });
    expect(feed("ArrowDown", "board")).toMatchObject({ command: "focus.down" });
    expect(feed("PageDown", "board")).toEqual({ kind: "none" });
  });

  test("j and k still move to the next and previous bead in the modal", () => {
    expect(new KeySequencer(BINDINGS).feed("j", "modal", 0)).toMatchObject({ command: "focus.down" });
    expect(new KeySequencer(BINDINGS).feed("k", "modal", 0)).toMatchObject({ command: "focus.up" });
  });

  test("no key is bound twice in one scope", () => {
    for (const scope of ["board", "tree", "attention", "modal", "help", "edit"] as const) {
      const seqs = BINDINGS.filter((b) => b.scopes.includes(scope)).map((b) => b.seq);
      expect(new Set(seqs).size).toBe(seqs.length);
    }
  });

  test("the help dialog lists the scroll keys", () => {
    const rows = helpGroups().find(([g]) => g === "Bead modal")?.[1] ?? [];
    expect(rows.find((r) => r.label === "Scroll down")?.seqs).toEqual(["ArrowDown"]);
    expect(rows.find((r) => r.label === "Scroll up a page")?.seqs).toEqual(["PageUp"]);
  });
});

describe("keyCaps", () => {
  test("splits sequences and names modifiers and arrows", () => {
    expect(keyCaps("g x")).toEqual(["g", "x"]);
    expect(keyCaps("S-ArrowLeft")).toEqual(["Shift", "←"]);
    expect(keyCaps("C-d")).toEqual(["Ctrl", "d"]);
    expect(keyCaps("M-z")).toEqual(["⌘", "z"]);
  });
});

describe("shortcutHint", () => {
  test("is the first key bound to the command, as a tooltip shows it", () => {
    expect(shortcutHint("theme.menu")).toBe("t");
    expect(shortcutHint("help.toggle")).toBe("?");
    expect(shortcutHint("fold.toggle")).toBe("z a");
    expect(shortcutHint("filter.linked")).toBe("f x");
    expect(shortcutHint("card.edit")).toBe("e");
  });

  test("is null for a command with no key", () => {
    expect(shortcutHint("no.such.command")).toBeNull();
  });
});

describe("view and needs-attention bindings", () => {
  const fire = (keys: string[], scope: KeyScope) => {
    const s = new KeySequencer();
    const r = keys.map((k, i) => s.feed(k, scope, i)).at(-1);
    return r?.kind === "command" ? r.command : r?.kind;
  };

  test("g b and g p switch views from every view, but not from a dialog", () => {
    for (const scope of ["board", "tree", "attention"] as const) {
      expect(fire(["g", "b"], scope)).toBe("view.board");
      expect(fire(["g", "p"], scope)).toBe("view.bigPicture");
    }
    expect(fire(["g", "p"], "modal")).toBe("none");
    expect(fire(["g", "g"], "board")).toBe("focus.first");
  });

  test("a toggles the drawer in the Big Picture only", () => {
    expect(fire(["a"], "tree")).toBe("attention.toggle");
    expect(fire(["a"], "attention")).toBe("attention.toggle");
    expect(fire(["a"], "board")).toBe("none");
  });

  test("in the drawer, j k h l, arrows, Enter, r and Esc are drawer commands", () => {
    const want: [string, string][] = [
      ["j", "attention.down"],
      ["ArrowDown", "attention.down"],
      ["k", "attention.up"],
      ["h", "attention.left"],
      ["l", "attention.right"],
      ["ArrowRight", "attention.right"],
      ["Enter", "attention.open"],
      ["Space", "attention.open"],
      ["r", "attention.graph"],
      ["Escape", "attention.close"],
      ["w", "attention.switch"],
    ];
    for (const [k, command] of want) expect(fire([k], "attention")).toBe(command);
    // The board keeps its own meaning for the same keys.
    expect(fire(["j"], "board")).toBe("focus.down");
    expect(fire(["j"], "tree")).toBe("tree.down");
    expect(fire(["w"], "tree")).toBe("attention.switch");
  });

  test("in the tree, keys move, fold, open and graph tree rows", () => {
    const want: [string[], string][] = [
      [["j"], "tree.down"],
      [["ArrowUp"], "tree.up"],
      [["g", "g"], "tree.first"],
      [["G"], "tree.last"],
      [["h"], "tree.collapse"],
      [["ArrowRight"], "tree.expand"],
      [["Enter"], "tree.open"],
      [["n"], "tree.openNext"],
      [["r"], "tree.graph"],
      [["z", "a"], "tree.foldToggle"],
      [["z", "o"], "tree.foldOpen"],
      [["z", "c"], "tree.foldClose"],
      [["z", "R"], "tree.foldOpenAll"],
      [["z", "M"], "tree.foldCloseAll"],
      [["a"], "attention.toggle"],
    ];
    for (const [keys, command] of want) expect(fire(keys, "tree")).toBe(command);
    // The tree's keys stay out of the drawer and the board.
    expect(fire(["z", "a"], "board")).toBe("fold.toggle");
    expect(fire(["j"], "attention")).toBe("attention.down");
  });

  test("help, tooltip and theme keys work in the Big Picture too", () => {
    for (const scope of ["tree", "attention"] as const) {
      expect(fire(["?"], scope)).toBe("help.toggle");
      expect(fire(["K"], scope)).toBe("tooltip.show");
      expect(fire(["t"], scope)).toBe("theme.menu");
    }
  });

  test("every bound command has a help entry", () => {
    const helped = new Set(COMMAND_HELP.map((h) => h.command));
    for (const b of BINDINGS) expect(helped.has(b.command)).toBe(true);
  });

  test("help has Views and Needs attention groups before Other", () => {
    const groups = helpGroups().map(([g]) => g);
    expect(groups.indexOf("Views")).toBeGreaterThan(-1);
    expect(groups.indexOf("Needs attention")).toBeGreaterThan(groups.indexOf("Views"));
    expect(groups.indexOf("Other")).toBeGreaterThan(groups.indexOf("Needs attention"));
  });
});

describe("helpSections", () => {
  const cmds = (rows: { command: string }[]) => rows.map((r) => r.command);
  const hereCmds = (s: ReturnType<typeof helpSections>) => s.here.flatMap(([, r]) => cmds(r));
  const elseCmds = (s: ReturnType<typeof helpSections>) => s.elsewhere.flatMap(([, r]) => cmds(r));

  test("every documented command lands in exactly one place, except keys that only work inside help", () => {
    const all = helpGroups()
      .flatMap(([, r]) => r.filter((row) => !row.scopes.every((sc) => sc === "help")))
      .map((row) => row.command)
      .sort();
    expect(all).not.toContain("help.elsewhere");
    for (const scope of ["board", "tree", "attention", "modal", "graph"] as const) {
      const s = helpSections(scope);
      expect([...hereCmds(s), ...cmds(s.everywhere), ...elseCmds(s)].sort()).toEqual(all);
    }
  });

  test("the board leads with its own keys, and other contexts' keys are dimmed, not hidden", () => {
    const s = helpSections("board");
    expect(s.title).toBe("Board");
    expect(hereCmds(s)).toContain("card.open");
    expect(elseCmds(s)).toContain("modal.scrollDown");
    expect(elseCmds(s)).toContain("graph.close");
  });

  test("keys that work in every view are listed under everywhere", () => {
    const s = helpSections("tree");
    expect(cmds(s.everywhere)).toContain("help.toggle");
    expect(hereCmds(s)).not.toContain("help.toggle");
  });

  test("a global command that does not work in the context is not claimed as everywhere", () => {
    const s = helpSections("modal");
    expect(cmds(s.everywhere)).not.toContain("theme.menu");
    expect(elseCmds(s)).toContain("theme.menu");
  });

  test("graph and modal scopes get their own heading and keys", () => {
    expect(helpSections("graph").title).toBe("Dependency graph");
    expect(hereCmds(helpSections("graph"))).toContain("graph.close");
    expect(hereCmds(helpSections("modal"))).toContain("modal.scrollDown");
  });

  test("help and edit fall back to the board", () => {
    expect(helpSections("help").context).toBe("board");
    expect(helpSections("edit").context).toBe("board");
  });
});

describe("showsLogicalRing", () => {
  test("rings the logically focused card only while the modal is open", async () => {
    const { showsLogicalRing } = await import("../src/ui/lib/focus-ring.ts");
    expect(showsLogicalRing("a", { openId: "a", focusId: "c" })).toBe(false);
    expect(showsLogicalRing("c", { openId: "a", focusId: "c" })).toBe(true);
    expect(showsLogicalRing("c", { openId: null, focusId: "c" })).toBe(false);
  });
});

describe("modal back key", () => {
  test("Backspace and Alt+Left go back, in the modal only, and show in the help", () => {
    const back = BINDINGS.filter((b) => b.command === "modal.back");
    expect(back.map((b) => b.seq).sort()).toEqual(["A-ArrowLeft", "Backspace"]);
    for (const b of back) expect(b.scopes).toEqual(["modal"]);
    const rows = helpGroups().find(([g]) => g === "Bead modal")?.[1] ?? [];
    expect(rows.some((r) => r.seqs.includes("Backspace"))).toBe(true);
  });
});
