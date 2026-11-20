import { describe, expect, test } from "bun:test";
import {
  canRun,
  createKeyHandler,
  currentScope,
  handlerFor,
  isNativeControl,
  isTypingTarget,
  registerCommands,
  runCommand,
  type ElementInfo,
  type KeyPress,
  type TargetInfo,
} from "../src/ui/lib/keyboard.ts";
import { KeySequencer, type Binding, type KeyScope } from "../src/ui/lib/keys.ts";

const BODY: ElementInfo = { tag: "body" };
const CARD: TargetInfo = [{ tag: "div", id: true }, BODY];
const BUTTON: TargetInfo = [{ tag: "button" }, BODY];
const INPUT: TargetInfo = [{ tag: "input", type: "text" }, BODY];

/** A key press on `target` (the body unless given), with no modifiers. */
function press(key: string, more: Partial<KeyPress> = {}): KeyPress {
  return {
    key,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    defaultPrevented: false,
    isComposing: false,
    timeStamp: 0,
    target: [BODY],
    ...more,
  };
}

/** Small inline bindings, so routing is tested apart from the app's keymap. */
const KEYS: Binding[] = [
  { seq: "j", command: "t.down", scopes: ["board"] },
  { seq: "g g", command: "t.top", scopes: ["board"] },
  { seq: "Enter", command: "t.open", scopes: ["board"] },
  { seq: "Space", command: "t.select", scopes: ["board"] },
  { seq: "C-d", command: "t.page", scopes: ["board"] },
  { seq: "x", command: "t.modalOnly", scopes: ["modal"] },
];

/** Run a command's handler and say which registration ran it, or null when none applies. */
function runs(command: string, log: string[]): string | null {
  log.length = 0;
  handlerFor(command)?.(null, "");
  return log[0] ?? null;
}

describe("command routing", () => {
  test("the latest registration wins, and removing it restores the earlier one", () => {
    const log: string[] = [];
    const offA = registerCommands({ "test.cmd": () => void log.push("a") });
    const offB = registerCommands({ "test.cmd": () => void log.push("b") });
    expect(runs("test.cmd", log)).toBe("b");
    offB();
    expect(runs("test.cmd", log)).toBe("a");
    offA();
    expect(runs("test.cmd", log)).toBeNull();
  });

  test("a registration whose `when` is false is passed over, so the active pane gets the command", () => {
    const log: string[] = [];
    let pane: "tree" | "drawer" = "tree";
    const offTree = registerCommands({ "test.move": () => void log.push("tree") }, { when: () => pane === "tree" });
    const offDrawer = registerCommands(
      { "test.move": () => void log.push("drawer") },
      { when: () => pane === "drawer" },
    );
    expect(runs("test.move", log)).toBe("tree");
    pane = "drawer";
    expect(runs("test.move", log)).toBe("drawer");
    offDrawer();
    expect(runs("test.move", log)).toBeNull();
    pane = "tree";
    expect(runs("test.move", log)).toBe("tree");
    offTree();
  });

  test("the same function registered twice is removed once per unregister", () => {
    const fn = (): void => {};
    const off1 = registerCommands({ "test.same": fn });
    const off2 = registerCommands({ "test.same": fn }, { when: () => false });
    off2();
    expect(handlerFor("test.same")).toBe(fn);
    off1();
    expect(handlerFor("test.same")).toBeUndefined();
  });
});

describe("running a command from a menu", () => {
  test("runs the handler with no event and the sequence the keys would give, only where they are bound", () => {
    let scope: KeyScope = "board";
    createKeyHandler(() => scope);
    expect(currentScope()).toBe("board");
    const got: [KeyboardEvent | null, string][] = [];
    const off = registerCommands({ "card.priority": (e, seq) => void got.push([e, seq]) });
    expect(canRun("card.priority", "3")).toBe(true);
    expect(runCommand("card.priority", "3")).toBe(true);
    expect(got).toEqual([[null, "3"]]);
    // "m 3" is card.moveTo's, not card.priority's; and in the tree, priority keys are not bound.
    expect(runCommand("card.priority", "m 3")).toBe(false);
    scope = "tree";
    expect(canRun("card.priority", "3")).toBe(false);
    expect(runCommand("card.priority", "3")).toBe(false);
    expect(got).toHaveLength(1);
    off();
  });

  test("a command with no handler that applies cannot run, and a handler that declines reports it", () => {
    createKeyHandler(() => "board");
    expect(canRun("card.edit", "e")).toBe(false);
    const off = registerCommands({ "card.edit": () => false });
    expect(canRun("card.edit", "e")).toBe(true);
    expect(runCommand("card.edit", "e")).toBe(false);
    off();
  });
});

/**
 * A key handler over KEYS with a fresh sequencer, and a handler for each command that logs `command seq`.
 * `declines` lists commands whose handler returns false.
 */
function router(scope: KeyScope = "board", declines: string[] = []) {
  const log: string[] = [];
  const events: (KeyboardEvent | null)[] = [];
  const off = registerCommands(
    Object.fromEntries(
      KEYS.map((b) => [
        b.command,
        (e: KeyboardEvent | null, seq: string) => {
          log.push(`${b.command} ${seq}`);
          events.push(e);
          return declines.includes(b.command) ? false : undefined;
        },
      ]),
    ),
  );
  const handle = createKeyHandler(() => scope, new KeySequencer(KEYS));
  return { handle, log, events, off };
}

describe("key routing", () => {
  test("a bound key runs its command with its sequence and is used", () => {
    const r = router();
    expect(r.handle(press("j"))).toBe(true);
    expect(r.log).toEqual(["t.down j"]);
    r.off();
  });

  test("the handler gets the event it was given, and null without one", () => {
    const r = router();
    const event = { key: "j" } as KeyboardEvent;
    r.handle(press("j"), event);
    r.handle(press("j"));
    expect(r.events).toEqual([event, null]);
    r.off();
  });

  test("a handler that declines leaves the key its default", () => {
    const r = router("board", ["t.down"]);
    expect(r.handle(press("j"))).toBe(false);
    expect(r.log).toEqual(["t.down j"]);
    r.off();
  });

  test("a bound command with no handler is not used", () => {
    const handle = createKeyHandler(() => "board", new KeySequencer(KEYS));
    expect(handle(press("j"))).toBe(false);
  });

  test("an unbound key, or one bound only in another scope, is not used", () => {
    const r = router();
    expect(r.handle(press("q"))).toBe(false);
    expect(r.handle(press("x"))).toBe(false);
    expect(r.log).toEqual([]);
    r.off();
    const m = router("modal");
    expect(m.handle(press("x"))).toBe(true);
    expect(m.handle(press("j"))).toBe(false);
    expect(m.log).toEqual(["t.modalOnly x"]);
    m.off();
  });

  test("modifiers are part of the key", () => {
    const r = router();
    expect(r.handle(press("d", { ctrlKey: true }))).toBe(true);
    expect(r.handle(press("d"))).toBe(false);
    expect(r.log).toEqual(["t.page C-d"]);
    r.off();
  });

  test("a prefix is used while it waits, and its sequence runs on the next key", () => {
    const r = router();
    expect(r.handle(press("g"))).toBe(true);
    expect(r.log).toEqual([]);
    expect(r.handle(press("g"))).toBe(true);
    expect(r.log).toEqual(["t.top g g"]);
    r.off();
  });

  test("a prefix times out by the press's timeStamp", () => {
    const r = router();
    r.handle(press("g", { timeStamp: 0 }));
    expect(r.handle(press("g", { timeStamp: 5000 }))).toBe(true);
    expect(r.log).toEqual([]);
    r.off();
  });

  test("a bare modifier press is ignored and does not break a pending prefix", () => {
    const r = router();
    r.handle(press("g"));
    expect(r.handle(press("Shift", { shiftKey: true }))).toBe(false);
    r.handle(press("g"));
    expect(r.log).toEqual(["t.top g g"]);
    r.off();
  });

  test("a press something else already handled, or an IME composition, is ignored and not fed to the sequencer", () => {
    const r = router();
    r.handle(press("g"));
    expect(r.handle(press("j", { defaultPrevented: true }))).toBe(false);
    expect(r.handle(press("j", { isComposing: true }))).toBe(false);
    expect(r.log).toEqual([]);
    r.handle(press("g"));
    expect(r.log).toEqual(["t.top g g"]);
    r.off();
  });

  test("keys typed into a field never run commands, and drop a pending prefix", () => {
    const r = router();
    r.handle(press("g"));
    expect(r.handle(press("j", { target: INPUT }))).toBe(false);
    expect(r.handle(press("g"))).toBe(true); // a fresh prefix, not "g g"
    expect(r.log).toEqual([]);
    r.off();
  });

  test("Enter and Space keep their native meaning on a control, but run commands on a card", () => {
    const r = router();
    expect(r.handle(press("Enter", { target: BUTTON }))).toBe(false);
    expect(r.handle(press(" ", { target: BUTTON }))).toBe(false);
    expect(r.log).toEqual([]);
    expect(r.handle(press("Enter", { target: CARD }))).toBe(true);
    expect(r.handle(press(" ", { target: CARD }))).toBe(true);
    expect(r.log).toEqual(["t.open Enter", "t.select Space"]);
    r.off();
  });

  test("other keys on a focused control still run commands", () => {
    const r = router();
    expect(r.handle(press("j", { target: BUTTON }))).toBe(true);
    expect(r.log).toEqual(["t.down j"]);
    r.off();
  });

  test("the scope is read at each press", () => {
    let scope: KeyScope = "board";
    const handle = createKeyHandler(() => scope, new KeySequencer(KEYS));
    const off = registerCommands({ "t.modalOnly": () => {} });
    expect(handle(press("x"))).toBe(false);
    scope = "modal";
    expect(handle(press("x"))).toBe(true);
    expect(currentScope()).toBe("modal");
    off();
  });
});

describe("isTypingTarget", () => {
  test("text fields, text areas, selects and editable text are typing targets", () => {
    expect(isTypingTarget([{ tag: "textarea" }])).toBe(true);
    expect(isTypingTarget([{ tag: "select" }])).toBe(true);
    expect(isTypingTarget([{ tag: "div", contentEditable: true }])).toBe(true);
    for (const type of ["text", "search", "email", "number", "password"])
      expect(isTypingTarget([{ tag: "input", type }])).toBe(true);
  });

  test("an input with no type reported is a text field", () => {
    expect(isTypingTarget([{ tag: "input" }])).toBe(true);
  });

  test("inputs that are controls are not", () => {
    for (const type of ["checkbox", "radio", "button", "submit", "reset", "range", "color"])
      expect(isTypingTarget([{ tag: "input", type }])).toBe(false);
  });

  test("anything else is not, whatever its ancestors are", () => {
    expect(isTypingTarget([])).toBe(false);
    expect(isTypingTarget([{ tag: "div" }])).toBe(false);
    expect(isTypingTarget(BUTTON)).toBe(false);
    expect(isTypingTarget([{ tag: "span" }, { tag: "label" }, { tag: "textarea" }])).toBe(false);
  });
});

describe("isNativeControl", () => {
  test("buttons, links with an href, summaries and menu items are controls", () => {
    expect(isNativeControl(BUTTON)).toBe(true);
    expect(isNativeControl([{ tag: "a", href: true }])).toBe(true);
    expect(isNativeControl([{ tag: "summary" }])).toBe(true);
    expect(isNativeControl([{ tag: "div", role: "menuitem" }])).toBe(true);
  });

  test("so is anything inside one", () => {
    expect(isNativeControl([{ tag: "span" }, { tag: "button" }, BODY])).toBe(true);
    expect(isNativeControl([{ tag: "span" }, { tag: "a", href: true }, BODY])).toBe(true);
  });

  test("a link without an href, another role, and plain elements are not", () => {
    expect(isNativeControl([{ tag: "a" }])).toBe(false);
    expect(isNativeControl([{ tag: "div", role: "button" }])).toBe(false);
    expect(isNativeControl([{ tag: "div" }, BODY])).toBe(false);
    expect(isNativeControl([])).toBe(false);
  });

  test("a card or group header is not, even inside a control", () => {
    expect(isNativeControl(CARD)).toBe(false);
    expect(isNativeControl([{ tag: "button", id: true }])).toBe(false);
    expect(isNativeControl([{ tag: "div", id: true }, { tag: "button" }])).toBe(false);
  });

  test("the fold chevron is not, nor anything inside it", () => {
    expect(isNativeControl([{ tag: "button", fold: true }, BODY])).toBe(false);
    expect(isNativeControl([{ tag: "svg" }, { tag: "button", fold: true }, BODY])).toBe(false);
  });
});
