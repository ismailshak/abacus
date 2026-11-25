import { describe, expect, test } from "bun:test";
import {
  BINDINGS,
  COMMAND_HELP,
  helpGroups,
  helpSections,
  isPrintKey,
  keyCaps,
  KeySequencer,
  normalizeKey,
  shortcutHint,
  type Binding,
  type CommandHelp,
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

// Inline fixtures: command ids and sequences here belong to the test, not to the real keymap.
const FIX: Binding[] = [
  { seq: "j", command: "a.down", scopes: ["board", "modal"] },
  { seq: "L", command: "a.right", scopes: ["board"] },
  { seq: "g g", command: "a.first", scopes: ["board"] },
  { seq: "g x", command: "a.link", scopes: ["board"] },
  { seq: "Enter", command: "m.only", scopes: ["modal"] },
  { seq: "?", command: "h.toggle", scopes: ["board", "tree", "attention", "modal", "help"] },
  { seq: "t", command: "t.menu", scopes: ["board", "tree", "attention"] },
  { seq: "w", command: "b.only", scopes: ["board"] },
  { seq: "q", command: "h.inner", scopes: ["help"] },
  { seq: "0", command: "card.priority", scopes: ["board"] },
  { seq: "1", command: "card.priority", scopes: ["board"] },
  { seq: "2", command: "card.priority", scopes: ["board"] },
  { seq: "e", command: "e.one", scopes: ["board"] },
  { seq: "M-e", command: "e.one", scopes: ["board"] },
];

describe("KeySequencer", () => {
  test("single keys fire at once", () => {
    const s = new KeySequencer(FIX);
    expect(s.feed("j", "board", 0)).toEqual({ kind: "command", command: "a.down", seq: "j" });
    expect(s.feed("L", "board", 10)).toEqual({ kind: "command", command: "a.right", seq: "L" });
  });

  test("a shared prefix waits for the next key", () => {
    const s = new KeySequencer(FIX);
    expect(s.feed("g", "board", 0)).toEqual({ kind: "pending" });
    expect(s.pending).toBe("g");
    expect(s.feed("g", "board", 100)).toEqual({ kind: "command", command: "a.first", seq: "g g" });
    expect(s.feed("g", "board", 200)).toEqual({ kind: "pending" });
    expect(s.feed("x", "board", 300)).toEqual({ kind: "command", command: "a.link", seq: "g x" });
  });

  test("a prefix times out", () => {
    const s = new KeySequencer(FIX, 900);
    s.feed("g", "board", 0);
    expect(s.feed("x", "board", 1000)).toEqual({ kind: "none" });
  });

  test("a key ending a dead prefix is tried on its own", () => {
    const s = new KeySequencer(FIX);
    s.feed("g", "board", 0);
    expect(s.feed("j", "board", 50)).toEqual({ kind: "command", command: "a.down", seq: "j" });
    expect(s.pending).toBe("");
  });

  test("scopes limit bindings", () => {
    const s = new KeySequencer(FIX);
    expect(s.feed("Enter", "board", 0)).toEqual({ kind: "none" });
    expect(s.feed("Enter", "modal", 0)).toMatchObject({ command: "m.only" });
    expect(s.feed("L", "modal", 0)).toEqual({ kind: "none" });
  });

  test("a prefix only pends in scopes that have a sequence for it", () => {
    const s = new KeySequencer(FIX);
    expect(s.feed("g", "modal", 0)).toEqual({ kind: "none" });
  });
});

describe("keymap invariants", () => {
  test("no sequence is bound twice in one scope", () => {
    const seen = new Set<string>();
    for (const b of BINDINGS)
      for (const scope of b.scopes) {
        const k = `${scope}:${b.seq}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
  });

  test("every bound command has a help entry", () => {
    const helped = new Set(COMMAND_HELP.map((h) => h.command));
    for (const b of BINDINGS) expect(helped.has(b.command)).toBe(true);
  });
});

describe("isPrintKey", () => {
  const press = (key: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>>) => ({
    key,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    ...mods,
  });

  test("is the platform's modifier with p, in either case", () => {
    expect(isPrintKey(press("p", { metaKey: true }), "M-")).toBe(true);
    expect(isPrintKey(press("P", { metaKey: true }), "M-")).toBe(true);
    expect(isPrintKey(press("p", { ctrlKey: true }), "C-")).toBe(true);
  });

  test("is not the other platform's modifier, a bare p, or p with extra modifiers", () => {
    expect(isPrintKey(press("p", { ctrlKey: true }), "M-")).toBe(false);
    expect(isPrintKey(press("p", { metaKey: true }), "C-")).toBe(false);
    expect(isPrintKey(press("p", {}), "M-")).toBe(false);
    expect(isPrintKey(press("p", { metaKey: true, shiftKey: true }), "M-")).toBe(false);
    expect(isPrintKey(press("p", { metaKey: true, altKey: true }), "M-")).toBe(false);
  });
});

describe("go to bead", () => {
  test("Mod+P is bound in every view, the bead modal, the graph and the box itself, but not in help or settings", () => {
    const scopes = BINDINGS.filter((b) => b.command === "bead.goto").flatMap((b) => b.scopes);
    expect(new Set(scopes)).toEqual(new Set(["board", "tree", "attention", "modal", "graph", "goto"]));
  });

  test("while the box is open nothing but its own key is bound, so every other menu bar item is off", () => {
    const bound = BINDINGS.filter((b) => b.scopes.includes("goto")).map((b) => b.command);
    expect(new Set(bound)).toEqual(new Set(["bead.goto"]));
  });

  test("help for the box's scope falls back to the board's keys", () => {
    expect(helpSections("goto").context).toBe("board");
  });

  test("the help dialog lists it under Everywhere", () => {
    expect(helpSections("board").everywhere.map((r) => r.command)).toContain("bead.goto");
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
    expect(shortcutHint("a.first", FIX)).toBe("g g");
    expect(shortcutHint("e.one", FIX)).toBe("e");
  });

  test("is null for a command with no key", () => {
    expect(shortcutHint("no.such.command", FIX)).toBeNull();
  });
});

describe("helpGroups and helpSections", () => {
  const HELP: CommandHelp[] = [
    { command: "a.down", group: "G1", label: "x" },
    { command: "a.right", group: "G1", label: "x" },
    { command: "a.first", group: "G2", label: "x" },
    { command: "m.only", group: "G2", label: "x" },
    { command: "h.toggle", group: "G3", label: "x" },
    { command: "t.menu", group: "G3", label: "x" },
    { command: "b.only", group: "G3", label: "x" },
    { command: "h.inner", group: "G3", label: "x" },
    { command: "card.priority", group: "G4", label: "x" },
    { command: "e.one", group: "G4", label: "x" },
    { command: "unbound.cmd", group: "G5", label: "x" },
  ];
  const cmds = (rows: { command: string }[]) => rows.map((r) => r.command);
  const sections = (scope: Parameters<typeof helpSections>[0]) => helpSections(scope, FIX, HELP);
  const hereCmds = (s: ReturnType<typeof helpSections>) => s.here.flatMap(([, r]) => cmds(r));
  const elseCmds = (s: ReturnType<typeof helpSections>) => s.elsewhere.flatMap(([, r]) => cmds(r));

  test("groups follow help order, and a command with no binding is skipped", () => {
    const groups = helpGroups(FIX, HELP);
    expect(groups.map(([g]) => g)).toEqual(["G1", "G2", "G3", "G4"]);
    expect(groups[0]?.[1].map((r) => r.command)).toEqual(["a.down", "a.right"]);
  });

  test("a row lists every sequence and every scope it works in", () => {
    const row = helpGroups(FIX, HELP)
      .flatMap(([, r]) => r)
      .find((r) => r.command === "e.one");
    expect(row).toMatchObject({ seqs: ["e", "M-e"], range: false, scopes: ["board"] });
    const down = helpGroups(FIX, HELP)[0]?.[1][0];
    expect([...(down?.scopes ?? [])].sort()).toEqual(["board", "modal"]);
  });

  test("a number-key run is a range: first and last key", () => {
    const row = helpGroups(FIX, HELP)
      .flatMap(([, r]) => r)
      .find((r) => r.command === "card.priority");
    expect(row).toMatchObject({ seqs: ["0", "2"], range: true });
  });

  test("every documented command lands in exactly one place, except keys that only work inside help", () => {
    const all = helpGroups(FIX, HELP)
      .flatMap(([, r]) => r.filter((row) => !row.scopes.every((sc) => sc === "help")))
      .map((row) => row.command)
      .sort();
    expect(all).not.toContain("h.inner");
    for (const scope of ["board", "tree", "attention", "modal"] as const) {
      const s = sections(scope);
      expect([...hereCmds(s), ...cmds(s.everywhere), ...elseCmds(s)].sort()).toEqual(all);
    }
  });

  test("the context's own keys lead, and other contexts' keys are dimmed, not hidden", () => {
    const s = sections("board");
    expect(hereCmds(s)).toContain("a.right");
    expect(elseCmds(s)).toContain("m.only");
  });

  test("keys that work in every view are listed under everywhere", () => {
    const s = sections("tree");
    expect(cmds(s.everywhere)).toContain("t.menu");
    expect(hereCmds(s)).not.toContain("t.menu");
  });

  test("a global command that does not work in the context is not claimed as everywhere", () => {
    const s = sections("modal");
    expect(cmds(s.everywhere)).not.toContain("t.menu");
    expect(elseCmds(s)).toContain("t.menu");
  });

  test("help, edit and settings fall back to the board", () => {
    expect(sections("help").context).toBe("board");
    expect(sections("edit").context).toBe("board");
    expect(sections("settings").context).toBe("board");
  });
});

describe("showsLogicalRing", () => {
  test("rings the logically focused card only while the modal is open", async () => {
    const { showsLogicalRing } = await import("../src/ui/lib/focus-ring.ts");
    expect(showsLogicalRing("a", { openId: "a", focusId: "c" })).toBe(false);
    expect(showsLogicalRing("c", { openId: "a", focusId: "c" })).toBe(true);
    expect(showsLogicalRing("c", { openId: null, focusId: "c" })).toBe(false);
  });

  test("rings a group header the modal reached with j/k, keyed by its header key", async () => {
    const { showsLogicalRing } = await import("../src/ui/lib/focus-ring.ts");
    const { headerKey } = await import("../src/ui/lib/nesting.ts");
    const header = headerKey("p", "backlog");
    expect(showsLogicalRing(header, { openId: "p", focusId: header })).toBe(true);
    expect(showsLogicalRing("p", { openId: "p", focusId: header })).toBe(false);
  });
});
