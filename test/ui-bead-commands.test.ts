import { describe, expect, test } from "bun:test";
import { beadFromSearch, beadUrl, laneFromSeq, linkToCopy, withoutBeadParam } from "../src/ui/lib/bead-commands.ts";
import { epicFor } from "../src/ui/lib/filter.ts";
import type { Bead, LinkRule } from "../src/shared/types.ts";

const bead = (o: Partial<Bead>): Bead => ({ id: "x-1", issue_type: "task", parent: null, ...o }) as Bead;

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
    expect(beadFromSearch("?bead=proj-1&q=a")).toBe("proj-1");
    expect(beadFromSearch("?q=a")).toBeNull();
    expect(beadFromSearch("?bead=")).toBeNull();
    expect(withoutBeadParam("?bead=proj-1&q=a")).toBe("?q=a");
    expect(withoutBeadParam("?bead=proj-1")).toBe("");
  });
  test("round-trips an id", () => {
    const url = beadUrl("http://h:1/", "proj-a.b");
    expect(url).toBe("http://h:1/?bead=proj-a.b");
    expect(beadFromSearch(new URL(url).search)).toBe("proj-a.b");
  });
});

describe("linkToCopy", () => {
  const rules: LinkRule[] = [{ from: "external_ref", match: "^tracker-(.+)$", url: "https://j/{1}" } as LinkRule];
  test("prefers the external link", () => {
    expect(linkToCopy({ id: "proj-1", external_ref: "tracker-ABC-1" }, rules, "http://h/")).toEqual({
      url: "https://j/ABC-1",
      kind: "external",
    });
  });
  test("falls back to a board URL", () => {
    expect(linkToCopy({ id: "proj-1", external_ref: null }, rules, "http://h/")).toEqual({
      url: "http://h/?bead=proj-1",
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
