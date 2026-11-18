import { describe, expect, test } from "bun:test";
import { beadFromSearch, beadUrl, laneFromSeq, linkToCopy, withoutBeadParam } from "../src/ui/lib/bead-commands.ts";
import { epicFor } from "../src/ui/lib/filter.ts";
import { BINDINGS, helpGroups, KeySequencer, type KeyScope } from "../src/ui/lib/keys.ts";
import type { Bead, LinkRule } from "../src/shared/types.ts";

const bead = (o: Partial<Bead>): Bead => ({ id: "x-1", issue_type: "task", parent: null, ...o }) as Bead;

function run(keys: string[], scope: KeyScope): string | null {
  const s = new KeySequencer(BINDINGS);
  let out: string | null = null;
  keys.forEach((k, i) => {
    const r = s.feed(k, scope, i);
    if (r.kind === "command") out = r.command;
  });
  return out;
}

describe("bindings", () => {
  test("copy and move sequences resolve", () => {
    expect(run(["y", "y"], "board")).toBe("card.copyId");
    expect(run(["y", "x"], "modal")).toBe("card.copyLink");
    expect(run(["m", "3"], "board")).toBe("card.moveTo");
    expect(run(["m", "9"], "modal")).toBe("card.moveTo");
  });
  test("filter-to-this keys resolve in their scopes and leave the pickers alone", () => {
    expect(run(["f", "E"], "board")).toBe("filter.thisEpic");
    expect(run(["f", "E"], "tree")).toBe("filter.thisEpic");
    expect(run(["f", "e"], "board")).toBe("filter.epic");
    expect(run(["f", "B"], "board")).toBe("filter.thisBucket");
    expect(run(["f", "T"], "board")).toBe("filter.thisType");
    expect(run(["f", "P"], "board")).toBe("filter.thisPriority");
    expect(run(["f", "A"], "board")).toBe("filter.thisAssignee");
    expect(run(["f", "B"], "tree")).toBeNull();
  });
  test("no binding is duplicated within a scope", () => {
    const seen = new Set<string>();
    for (const b of BINDINGS)
      for (const sc of b.scopes) {
        const k = `${sc}:${b.seq}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
  });
  test("help shows lane keys as a range", () => {
    const card = helpGroups().find(([g]) => g === "Card")?.[1];
    expect(card?.find((r) => r.seqs[0] === "m 1")).toMatchObject({
      label: "Move to lane 1 to 9",
      seqs: ["m 1", "m 9"],
      range: true,
    });
  });
});

describe("laneFromSeq", () => {
  test("is 0-based and bounded by the lane count", () => {
    expect(laneFromSeq("m 1", 4)).toBe(0);
    expect(laneFromSeq("m 4", 4)).toBe(3);
    expect(laneFromSeq("m 5", 4)).toBeNull();
    expect(laneFromSeq("m x", 4)).toBeNull();
    expect(laneFromSeq("m 0", 4)).toBeNull();
  });
});

describe("deep link", () => {
  test("parses and strips the bead parameter", () => {
    expect(beadFromSearch("?bead=w-1&q=a")).toBe("w-1");
    expect(beadFromSearch("?q=a")).toBeNull();
    expect(beadFromSearch("?bead=")).toBeNull();
    expect(withoutBeadParam("?bead=w-1&q=a")).toBe("?q=a");
    expect(withoutBeadParam("?bead=w-1")).toBe("");
  });
  test("round-trips an id", () => {
    const url = beadUrl("http://h:1/", "w-a.b");
    expect(url).toBe("http://h:1/?bead=w-a.b");
    expect(beadFromSearch(new URL(url).search)).toBe("w-a.b");
  });
});

describe("linkToCopy", () => {
  const rules: LinkRule[] = [{ from: "external_ref", match: "^tracker-(.+)$", url: "https://j/{1}" } as LinkRule];
  test("prefers the external link", () => {
    expect(linkToCopy({ id: "w-1", external_ref: "tracker-ABC-1" }, rules, "http://h/")).toEqual({
      url: "https://j/ABC-1",
      kind: "external",
    });
  });
  test("falls back to a board URL", () => {
    expect(linkToCopy({ id: "w-1", external_ref: null }, rules, "http://h/")).toEqual({
      url: "http://h/?bead=w-1",
      kind: "board",
    });
  });
});

describe("epicFor", () => {
  const epic = bead({ id: "e", issue_type: "epic" });
  const sub = bead({ id: "s", issue_type: "epic", parent: "e" });
  const task = bead({ id: "t", parent: "s" });
  const byId = new Map([epic, sub, task].map((b) => [b.id, b]));
  test("an epic is its own, others take the nearest epic", () => {
    expect(epicFor(epic, byId)).toBe("e");
    expect(epicFor(task, byId)).toBe("s");
    expect(epicFor(bead({ id: "o" }), byId)).toBeNull();
  });
});
