import { describe, expect, test } from "bun:test";
import { handlerFor, registerCommands } from "../src/ui/lib/keyboard.ts";

/** Run a command's handler and say which registration ran it, or null when none applies. */
function runs(command: string, log: string[]): string | null {
  log.length = 0;
  handlerFor(command)?.({} as KeyboardEvent, "");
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
