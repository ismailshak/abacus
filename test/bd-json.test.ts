import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { refusalCode } from "../src/server/beads/bd-cli.ts";
import {
  bdErrorMessage,
  KNOWN_KEYS,
  normalizeBead,
  normalizeComments,
  normalizeList,
  normalizePatch,
  normalizeStatuses,
  tryJson,
} from "../src/server/beads/bd-json.ts";

const DIR = join(import.meta.dir, "fixtures/bd-1.3.4");

interface Fixture {
  args: string[];
  code: number;
  stdout: string;
  stderr: string;
}

const fixture = (name: string): Fixture => JSON.parse(readFileSync(join(DIR, `${name}.json`), "utf8")) as Fixture;
const out = (name: string): unknown => tryJson(fixture(name).stdout);

describe("bd 1.3.4 fixtures", () => {
  test("every issue key bd emits is known", () => {
    const unknown = new Set<string>();
    for (const file of readdirSync(DIR)) {
      const json = tryJson(fixture(file.replace(/\.json$/, "")).stdout);
      if (!Array.isArray(json)) continue;
      for (const issue of json as Record<string, unknown>[])
        for (const key of Object.keys(issue)) if (!KNOWN_KEYS.has(key)) unknown.add(`${file}: ${key}`);
    }
    expect([...unknown]).toEqual([]);
  });

  test("list normalizes into the Bead shape", () => {
    const beads = normalizeList(out("list"));
    expect(beads.length).toBe(8);
    const seeds = beads.find((b) => b.title === "Buy seeds");
    const epic = beads.find((b) => b.title === "Plant a garden");
    const plant = beads.find((b) => b.title === "Plant seeds");
    expect(seeds).toMatchObject({
      description: "Tomatoes and **basil**",
      design: "Raised beds",
      acceptance_criteria: "Seeds bought",
      notes: "Check the shop",
      priority: 1,
      assignee: "alex",
      labels: ["b-home", "shopping"],
      parent: epic?.id,
      dependencies: [],
      comment_count: 0,
    });
    expect(seeds?.due_at).toMatch(/^2026-12-01T\d\d:00:00Z$/);
    expect(plant?.dependencies).toEqual([{ depends_on_id: seeds?.id ?? "", type: "blocks" }]);
    expect(epic).toMatchObject({ issue_type: "epic", parent: null, assignee: null, closed_at: null, notes: "" });
    expect(beads.find((b) => b.title === "In review thing")?.status).toBe("review");
    expect(beads.find((b) => b.title === "Done thing")).toMatchObject({ status: "closed", close_reason: "finished" });
    expect(beads.find((b) => b.title === "Someday thing")?.defer_until).toMatch(/^2027-01-15T/);
    expect(beads.find((b) => b.title === "No bucket yet")?.labels).toEqual([]);
    const report = beads.find((b) => b.title === "Write report");
    expect(report?.external_ref).toBe("tracker-abc12");
    expect(report?.dependencies[0]?.type).toBe("related");
  });

  test("list --id returns one issue in the list shape", () => {
    const [one] = normalizeList(out("list-one"));
    expect(one?.title).toBe("Buy seeds");
    expect(one?.parent).not.toBeNull();
  });

  test("statuses include the custom review status", () => {
    const statuses = normalizeStatuses(out("statuses"));
    expect(statuses.map((s) => s.name)).toEqual(
      expect.arrayContaining(["open", "in_progress", "blocked", "deferred", "closed", "review"]),
    );
    expect(statuses.find((s) => s.name === "review")).toEqual({
      name: "review",
      category: "wip",
      description: "",
      icon: "",
      custom: true,
    });
    expect(statuses.find((s) => s.name === "open")?.custom).toBe(false);
  });

  test("write output lacks dependencies, parent and counts, so patches leave them out", () => {
    for (const name of ["update", "claim", "close", "reopen"]) {
      const [raw] = out(name) as Record<string, unknown>[];
      expect(raw).toBeDefined();
      expect(raw).not.toHaveProperty("dependencies");
      expect(raw).not.toHaveProperty("parent");
      const patch = normalizePatch(raw);
      expect(patch).not.toHaveProperty("parent");
      expect(patch).not.toHaveProperty("dependencies");
      expect(patch).not.toHaveProperty("comment_count");
    }
    expect(normalizePatch((out("claim") as unknown[])[0])).toMatchObject({ status: "in_progress", assignee: "tester" });
    expect(normalizePatch((out("close") as unknown[])[0])).toMatchObject({ status: "closed", close_reason: "done" });
    expect(normalizePatch((out("reopen") as unknown[])[0])).toMatchObject({ status: "open", closed_at: null });
    expect(normalizePatch((out("update") as unknown[])[0]).labels).toContain("extra");
  });

  test("dep and delete output shapes", () => {
    expect(out("dep-add")).toMatchObject({ status: "added", type: "blocks" });
    expect(out("dep-remove")).toMatchObject({ status: "removed" });
    expect(out("delete-one")).toMatchObject({ deleted: expect.any(String) });
    expect(out("delete-many")).toMatchObject({ deleted: expect.any(Array) });
  });

  test("failure messages and refusal codes", () => {
    const claimed = bdErrorMessage(fixture("claim-refused"));
    expect(claimed).toContain('already assigned to "alex"');
    expect(refusalCode(claimed)).toBe("claimed");
    const blocked = bdErrorMessage(fixture("close-blocked"));
    expect(blocked).toContain("cannot close blocked issue");
    expect(refusalCode(blocked)).toBe("blocked");
    const missing = bdErrorMessage(fixture("update-missing"));
    expect(missing).toContain("no issue found");
    expect(refusalCode(missing)).toBe("bd_failed");
    expect(bdErrorMessage({ code: 3, stdout: "", stderr: "" })).toBe("bd exited with code 3");
    expect(bdErrorMessage({ code: -1, stdout: "", stderr: "" })).toBe("bd timed out");
  });
});

describe("normalizeBead", () => {
  test("fills defaults, sorts labels, trims fractional seconds", () => {
    expect(
      normalizeBead({ id: "x-1", labels: ["b", "a", "a"], created_at: "2026-01-01T00:00:00.123456Z" }),
    ).toMatchObject({ title: "", status: "open", priority: 2, labels: ["a", "b"], created_at: "2026-01-01T00:00:00Z" });
  });

  test("keeps metadata as stored; anything but an object becomes {}", () => {
    const meta = { refs: ["https://code.example/a/pull/1"], other: "keep" };
    expect(normalizeBead({ id: "x-1", metadata: meta }).metadata).toEqual(meta);
    expect(normalizeBead({ id: "x-1" }).metadata).toEqual({});
    expect(normalizeBead({ id: "x-1", metadata: "nope" }).metadata).toEqual({});
    expect(normalizeBead({ id: "x-1", metadata: ["a"] }).metadata).toEqual({});
  });

  test("rejects records without an id", () => {
    expect(() => normalizeBead({ title: "x" })).toThrow();
    expect(() => normalizeList({})).toThrow();
  });
});

describe("normalizeComments", () => {
  test("keeps well-formed comments oldest first and skips junk", () => {
    const raw = [
      { id: "b", issue_id: "x", author: "Bo", text: "later", created_at: "2026-02-02T00:00:00Z" },
      { id: "a", author: "Al", text: "first", created_at: "2026-01-01T00:00:00Z" },
      { id: "c", author: "Cy", text: 5, created_at: "2026-01-01T00:00:00Z" },
      { id: "d", author: "Di", text: "no time", created_at: "nope" },
      null,
    ];
    expect(normalizeComments(raw).map((c) => [c.id, c.author, c.text])).toEqual([
      ["a", "Al", "first"],
      ["b", "Bo", "later"],
    ]);
    expect(normalizeComments({ not: "an array" })).toEqual([]);
  });
});
