import { describe, expect, test } from "bun:test";
import { hashForView, keyScope, viewFromHash, viewScope, type ScopeState } from "../src/ui/lib/view.ts";

describe("view hash routing", () => {
  test("no hash is the board; #big-picture is the Big Picture", () => {
    expect(viewFromHash("")).toBe("board");
    expect(viewFromHash("#big-picture")).toBe("big-picture");
  });

  test("an unknown hash falls back to the board", () => {
    expect(viewFromHash("#graph")).toBe("board");
    expect(viewFromHash("#Big-Picture")).toBe("board");
    expect(viewFromHash("#")).toBe("board");
  });

  test("the board keeps a clean URL, and each view round-trips", () => {
    expect(hashForView("board")).toBe("");
    expect(hashForView("big-picture")).toBe("#big-picture");
    for (const v of ["board", "big-picture"] as const) expect(viewFromHash(hashForView(v))).toBe(v);
  });
});

describe("key scope", () => {
  const base: ScopeState = { helpOpen: false, modalOpen: false, view: "board", drawerOpen: true, pane: "drawer" };

  test("the board is the board scope whatever the drawer state", () => {
    expect(keyScope(base)).toBe("board");
    expect(keyScope({ ...base, drawerOpen: false, pane: "tree" })).toBe("board");
  });

  test("the Big Picture is the attention scope only with the drawer open and active", () => {
    const bp = { ...base, view: "big-picture" as const };
    expect(keyScope(bp)).toBe("attention");
    expect(keyScope({ ...bp, pane: "tree" })).toBe("tree");
    expect(keyScope({ ...bp, drawerOpen: false })).toBe("tree");
    expect(keyScope({ ...bp, drawerOpen: false, pane: "tree" })).toBe("tree");
  });

  test("dialogs win over the view: help first, then the bead modal", () => {
    const bp = { ...base, view: "big-picture" as const };
    expect(keyScope({ ...bp, modalOpen: true })).toBe("modal");
    expect(keyScope({ ...bp, modalOpen: true, helpOpen: true })).toBe("help");
    expect(keyScope({ ...base, helpOpen: true })).toBe("help");
  });

  test("the go-to box sits over the modal and the graph, under help and settings", () => {
    expect(keyScope({ ...base, gotoOpen: true })).toBe("goto");
    expect(keyScope({ ...base, gotoOpen: true, modalOpen: true, graphOpen: true })).toBe("goto");
    expect(keyScope({ ...base, gotoOpen: true, helpOpen: true })).toBe("help");
    expect(keyScope({ ...base, gotoOpen: true, settingsOpen: true })).toBe("settings");
  });

  test("the graph overlay sits over either view, under the dialogs", () => {
    const bp = { ...base, view: "big-picture" as const };
    expect(keyScope({ ...base, graphOpen: true })).toBe("graph");
    expect(keyScope({ ...bp, graphOpen: true })).toBe("graph");
    expect(keyScope({ ...bp, graphOpen: true, modalOpen: true })).toBe("modal");
    expect(keyScope({ ...bp, graphOpen: true, helpOpen: true })).toBe("help");
  });

  test("viewScope ignores dialogs", () => {
    expect(viewScope({ view: "big-picture", drawerOpen: true, pane: "drawer" })).toBe("attention");
    expect(viewScope({ view: "board", drawerOpen: true, pane: "drawer" })).toBe("board");
  });
});
