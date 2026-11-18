import { describe, expect, test } from "bun:test";
import {
  canRun,
  createKeyHandler,
  currentScope,
  handlerFor,
  registerCommands,
  runCommand,
} from "../src/ui/lib/keyboard.ts";
import type { KeyScope } from "../src/ui/lib/keys.ts";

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
