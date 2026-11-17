import { describe, expect, test } from "bun:test";
import { indexGraph } from "../src/shared/graph.ts";
import type { Bead } from "../src/shared/types.ts";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import { boardOptions, buildBoard } from "../src/ui/lib/board.ts";
import { holdKey } from "../src/ui/lib/peek-hold.ts";
import {
  peekAnchor,
  peekGroups,
  peekMarks,
  peekRelations,
  peekState,
  peekTargets,
  roleLabel,
  type PeekView,
} from "../src/ui/lib/peek.ts";
import { bead } from "./support/fakes.ts";

const dep = (to: string, type: string) => ({ issue_id: "", depends_on_id: to, type }) as Bead["dependencies"][number];
const rels = (anchor: string, beads: Bead[]) => peekRelations(anchor, indexGraph(beads));
const plain = (m: Map<string, string>) => Object.fromEntries([...m].sort());

describe("peekRelations", () => {
  test("blocks edges in both directions", () => {
    const beads = [
      bead("a", { dependencies: [dep("up", "blocks")] }),
      bead("up"),
      bead("down", { dependencies: [dep("a", "blocks")] }),
      bead("other"),
    ];
    expect(plain(rels("a", beads))).toEqual({ up: "blocker", down: "blocked" });
  });

  test("closed beads and closed edges are included", () => {
    const beads = [
      bead("a", { dependencies: [dep("done", "blocks")] }),
      bead("done", { status: "closed" }),
      bead("late", { status: "closed", dependencies: [dep("a", "blocks")] }),
    ];
    expect(plain(rels("a", beads))).toEqual({ done: "blocker", late: "blocked" });
  });

  test("soft links count in both directions", () => {
    const beads = [
      bead("a", { dependencies: [dep("r1", "related"), dep("d1", "discovered-from")] }),
      bead("r1"),
      bead("d1"),
      bead("s1", { dependencies: [dep("a", "supersedes")] }),
      bead("r2", { dependencies: [dep("a", "related")] }),
      bead("d2", { dependencies: [dep("a", "discovered-from")] }),
    ];
    expect(plain(rels("a", beads))).toEqual({
      d1: "related",
      d2: "related",
      r1: "related",
      r2: "related",
      s1: "related",
    });
  });

  test("parent and children are not relations, whether by the parent field or a parent-child dependency", () => {
    const beads = [
      bead("p"),
      bead("a", { parent: "p" }),
      bead("kid", { parent: "a" }),
      bead("odd", { dependencies: [dep("a", "parent-child")] }),
      bead("a2", { parent: "p", dependencies: [dep("p", "parent-child")] }),
    ];
    expect(rels("a", beads).size).toBe(0);
    expect(rels("a2", beads).size).toBe(0);
    expect(rels("p", beads).size).toBe(0);
  });

  test("other dependency types are ignored", () => {
    const beads = [
      bead("a", { dependencies: [dep("x", "waits-for")] }),
      bead("x", { dependencies: [dep("a", "tracks")] }),
    ];
    expect(rels("a", beads).size).toBe(0);
  });

  test("a bead related two ways gets the strongest role; the anchor never relates to itself", () => {
    const beads = [
      bead("a", { dependencies: [dep("x", "related"), dep("a", "blocks")] }),
      bead("x", { dependencies: [dep("a", "blocks")] }),
    ];
    expect(plain(rels("a", beads))).toEqual({ x: "blocked" });
    const both = [bead("a", { dependencies: [dep("x", "blocks")] }), bead("x", { dependencies: [dep("a", "blocks")] })];
    expect(plain(rels("a", both))).toEqual({ x: "blocker" });
  });

  test("dangling ids and an unknown anchor", () => {
    const beads = [bead("a", { dependencies: [dep("gone", "blocks")] })];
    expect(plain(rels("a", beads))).toEqual({ gone: "blocker" });
    expect(rels("nope", beads).size).toBe(0);
  });
});

test("roleLabel says was/waiting for closed beads", () => {
  expect(roleLabel("blocker", false)).toBe("Blocks this");
  expect(roleLabel("blocker", true)).toBe("Was blocking");
  expect(roleLabel("blocked", false)).toBe("Waiting on this");
  expect(roleLabel("blocked", true)).toBe("Was waiting");
  expect(roleLabel("related", true)).toBe("Related");
});

const NOW = Date.parse("2026-11-17T12:00:00Z");
const progress = (id: string, over: Partial<Bead> = {}) =>
  bead(id, { status: "in_progress", started_at: "2026-11-10T00:00:00Z", ...over });
const board = (beads: Bead[], folds = {}) => buildBoard(beads, boardOptions(DEFAULT_CONFIG, false, NOW), null, folds);

describe("peekAnchor", () => {
  const view = board([progress("p"), progress("s", { parent: "p" }), progress("t", { parent: "p" }), bead("lone")], {
    "p:progress": true,
  });

  test("hover wins over focus", () => {
    expect(peekAnchor(view, "lone", "p")).toBe("lone");
  });
  test("focus when nothing is hovered, or the hovered card is not shown", () => {
    expect(peekAnchor(view, null, "lone")).toBe("lone");
    expect(peekAnchor(view, "s", "lone")).toBe("lone");
  });
  test("a focused group header anchors on its parent when the parent is shown, else on nothing", () => {
    const split = board([bead("p"), progress("s", { parent: "p" })]);
    const hdr = split.lanes[1]?.stops[0] ?? "";
    expect(hdr.startsWith("hdr:p:")).toBe(true);
    expect(peekAnchor(split, null, hdr)).toBe("p");
    const away = board([
      bead("p", { status: "closed", closed_at: "2020-01-01T00:00:00Z" }),
      progress("s", { parent: "p" }),
    ]);
    expect(peekAnchor(away, null, away.lanes[1]?.stops[0] ?? "")).toBeNull();
  });
  test("nothing", () => {
    expect(peekAnchor(view, null, null)).toBeNull();
  });
});

describe("peekTargets and peekMarks", () => {
  test("a relative with a card marks its own card; one off the board has no stop", () => {
    const beads = [
      bead("a", { dependencies: [dep("b", "blocks"), dep("away", "blocks")] }),
      bead("b"),
      bead("away", { status: "deferred" }),
    ];
    const view = board(beads);
    const t = peekTargets(view, rels("a", beads));
    expect(t.map((x) => [x.id, x.stop])).toEqual([
      ["away", null],
      ["b", "b"],
    ]);
    expect([...peekMarks(t, "a")]).toEqual([["b", { role: "blocker", label: "Blocks this" }]]);
  });

  test("a relative folded away marks its group head with its own label", () => {
    const beads = [
      progress("a", { dependencies: [dep("s1", "blocks")] }),
      progress("p"),
      progress("s1", { parent: "p", status: "closed", closed_at: "2026-11-16T00:00:00Z" }),
      progress("s2", { parent: "p", dependencies: [dep("a", "blocks")] }),
    ];
    const view = board(beads, { "p:progress": true });
    const t = peekTargets(view, rels("a", beads));
    expect(t.find((x) => x.id === "s2")?.stop).toBe("p");
    const marks = peekMarks(t, "a");
    expect(marks.get("p")).toEqual({ role: "blocked", label: "Waiting on this" });
    expect(marks.get("s1")).toEqual({ role: "blocker", label: "Was blocking" });
  });

  test("a group head keeps the strongest role among the relatives hidden under it, and its own mark if it is a relative", () => {
    const beads = [
      progress("a", { dependencies: [dep("s1", "related"), dep("s2", "blocks"), dep("own", "related")] }),
      progress("p"),
      progress("s1", { parent: "p" }),
      progress("s2", { parent: "p" }),
      progress("own"),
      progress("q"),
      progress("sq", { parent: "q" }),
    ];
    beads[0]?.dependencies.push(dep("sq", "related"), dep("q", "blocks"));
    const marks = peekMarks(
      peekTargets(board(beads, { "p:progress": true, "q:progress": true }), rels("a", beads)),
      "a",
    );
    expect(marks.get("p")).toEqual({ role: "blocker", label: "Blocks this" });
    expect(marks.get("q")).toEqual({ role: "blocker", label: "Blocks this" });
    expect(marks.get("own")?.role).toBe("related");
  });

  test("the anchor is never marked, even as the head of a group that hides a relative", () => {
    const beads = [progress("p", { dependencies: [dep("s", "related")] }), progress("s", { parent: "p" })];
    const view = board(beads, { "p:progress": true });
    const t = peekTargets(view, rels("p", beads));
    expect(t[0]?.stop).toBe("p");
    expect(peekMarks(t, "p").size).toBe(0);
  });

  test("closed relatives say so", () => {
    const beads = [
      bead("a", { dependencies: [dep("old", "blocks")] }),
      bead("old", { status: "closed", closed_at: "2026-11-16T00:00:00Z" }),
    ];
    expect(peekTargets(board(beads), rels("a", beads))[0]?.label).toBe("Was blocking");
  });
});

test("peekState: anchor, ringed, dimmed, and nothing when there is nothing to show", () => {
  const view: PeekView = {
    anchor: "a",
    marks: new Map([["b", { role: "blocked", label: "Waiting on this" }]]),
    spotlight: true,
  };
  expect(peekState(null, "a")).toBeUndefined();
  expect(peekState(view, "a")).toBe("anchor");
  expect(peekState(view, "b")).toEqual({ role: "blocked", label: "Waiting on this" });
  expect(peekState(view, "c")).toBe("dim");
  const bare = { ...view, marks: new Map(), spotlight: false };
  expect(peekState(bare, "c")).toBeUndefined();
});

test("peekGroups keeps only roles with relatives, in order", () => {
  const t = [
    { id: "x", role: "related", label: "", stop: null },
    { id: "y", role: "blocker", label: "", stop: "y" },
  ] as const;
  expect(peekGroups(t).map((g) => [g.heading, g.targets.map((x) => x.id)])).toEqual([
    ["Blocked by", ["y"]],
    ["Related", ["x"]],
  ]);
});

describe("holdKey", () => {
  const setup = (opts: { enabled?: () => boolean; typing?: boolean } = {}) => {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    const log: boolean[] = [];
    const off = holdKey(win, doc, {
      key: "r",
      enabled: opts.enabled ?? (() => true),
      isTyping: () => opts.typing ?? false,
      onChange: (h) => log.push(h),
    });
    const fire = (type: string, init: Record<string, unknown> = {}) =>
      win.dispatchEvent(Object.assign(new Event(type), { key: "r", repeat: false, ...init }));
    return { win, doc, log, off, fire };
  };

  test("keydown starts, keyup ends; repeats do nothing", () => {
    const { log, fire } = setup();
    fire("keydown");
    fire("keydown", { repeat: true });
    fire("keydown", { repeat: true });
    expect(log).toEqual([true]);
    fire("keyup");
    expect(log).toEqual([true, false]);
  });

  test("keyup of R (shift released first) also ends it", () => {
    const { log, fire } = setup();
    fire("keydown");
    fire("keyup", { key: "R" });
    expect(log).toEqual([true, false]);
  });

  test("other keys, modified r, typing and a disabled state never start it", () => {
    const a = setup();
    a.fire("keydown", { key: "j" });
    a.fire("keydown", { key: "R" });
    a.fire("keydown", { metaKey: true });
    a.fire("keydown", { ctrlKey: true });
    expect(a.log).toEqual([]);
    const b = setup({ typing: true });
    b.fire("keydown");
    expect(b.log).toEqual([]);
    const c = setup({ enabled: () => false });
    c.fire("keydown");
    expect(c.log).toEqual([]);
  });

  test("a hold that was refused stays refused when the key repeats", () => {
    let ok = false;
    const { log, fire } = setup({ enabled: () => ok });
    fire("keydown");
    ok = true;
    fire("keydown", { repeat: true });
    expect(log).toEqual([]);
    fire("keydown");
    expect(log).toEqual([true]);
  });

  test("blur and a hidden tab end it; a visible tab does not", () => {
    const a = setup();
    a.fire("keydown");
    a.win.dispatchEvent(new Event("blur"));
    expect(a.log).toEqual([true, false]);
    const b = setup();
    b.fire("keydown");
    b.doc.dispatchEvent(new Event("visibilitychange"));
    expect(b.log).toEqual([true]);
    b.doc.hidden = true;
    b.doc.dispatchEvent(new Event("visibilitychange"));
    expect(b.log).toEqual([true, false]);
  });

  test("a second keyup is harmless, and removing the hold ends a running one and stops listening", () => {
    const { log, fire, off } = setup();
    fire("keyup");
    expect(log).toEqual([]);
    fire("keydown");
    off();
    expect(log).toEqual([true, false]);
    fire("keydown");
    expect(log).toEqual([true, false]);
  });
});
