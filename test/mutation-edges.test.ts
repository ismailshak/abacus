import { describe, expect, test } from "bun:test";
import { applyMutation, checkMutation, type MutationContext } from "../src/shared/mutations.ts";
import type { Bead, Mutation } from "../src/shared/types.ts";
import { bead, LABEL_BUCKETS } from "./support/fakes.ts";

const ctx: MutationContext = {
  statuses: ["open", "closed"],
  buckets: LABEL_BUCKETS,
  me: "me",
  now: () => "2026-06-01T12:00:00Z",
};
const mapOf = (...beads: Bead[]) => new Map(beads.map((b) => [b.id, b]));
function apply(beads: Map<string, Bead>, m: Mutation): Map<string, Bead> {
  expect(checkMutation(m, beads, ctx)).toBeNull();
  applyMutation(beads, m, ctx);
  return beads;
}

describe("dependency cycles", () => {
  const ab = () => mapOf(bead("a", { dependencies: [{ depends_on_id: "b", type: "blocks" }] }), bead("b"));

  test("self dependency is rejected", () => {
    expect(checkMutation({ op: "dep-add", id: "a", dependsOn: "a" }, ab(), ctx)?.code).toBe("invalid");
  });

  test("closing a two-bead cycle is left to bd: the local check accepts it and applying terminates", () => {
    const beads = apply(ab(), { op: "dep-add", id: "b", dependsOn: "a" });
    expect(beads.get("b")?.dependencies).toEqual([{ depends_on_id: "a", type: "blocks" }]);
    expect(beads.get("a")?.dependencies).toHaveLength(1);
  });

  test("a parent cycle does not hang a delete with children", () => {
    const beads = mapOf(bead("a", { parent: "b" }), bead("b", { parent: "a" }), bead("c"));
    applyMutation(beads, { op: "delete", id: "a", withChildren: true }, ctx);
    expect([...beads.keys()]).toEqual(["c"]);
  });
});

describe("duplicate dependency edges", () => {
  const one = () => mapOf(bead("a", { dependencies: [{ depends_on_id: "b", type: "blocks" }] }), bead("b"));

  test("adding the same edge again leaves one edge", () => {
    const beads = apply(one(), { op: "dep-add", id: "a", dependsOn: "b" });
    expect(beads.get("a")?.dependencies).toEqual([{ depends_on_id: "b", type: "blocks" }]);
  });

  test("adding an existing target with another type replaces the edge rather than doubling it", () => {
    const beads = apply(one(), { op: "dep-add", id: "a", dependsOn: "b", type: "related" });
    expect(beads.get("a")?.dependencies).toEqual([{ depends_on_id: "b", type: "related" }]);
  });

  test("a new edge keeps the list sorted by target", () => {
    const beads = apply(
      mapOf(bead("a", { dependencies: [{ depends_on_id: "c", type: "blocks" }] }), bead("b"), bead("c")),
      {
        op: "dep-add",
        id: "a",
        dependsOn: "b",
      },
    );
    expect(beads.get("a")?.dependencies.map((d) => d.depends_on_id)).toEqual(["b", "c"]);
  });

  test("removing an edge that is not there is invalid", () => {
    expect(checkMutation({ op: "dep-remove", id: "b", dependsOn: "a" }, one(), ctx)?.code).toBe("invalid");
  });
});

describe("bucket change", () => {
  test("a bead with no bucket label gains one and keeps its other labels", () => {
    const beads = apply(mapOf(bead("a", { labels: ["x", "y"] })), { op: "bucket", id: "a", bucket: "b-home" });
    expect(beads.get("a")?.labels).toEqual(["b-home", "x", "y"]);
  });

  test("a bead with no labels at all gains just the bucket", () => {
    const beads = apply(mapOf(bead("a", { labels: [] })), { op: "bucket", id: "a", bucket: "b-home" });
    expect(beads.get("a")?.labels).toEqual(["b-home"]);
  });

  test("replaces every existing bucket label and leaves the rest", () => {
    const beads = apply(mapOf(bead("a", { labels: ["b-one", "b-two", "x"] })), {
      op: "bucket",
      id: "a",
      bucket: "b-three",
    });
    expect(beads.get("a")?.labels).toEqual(["b-three", "x"]);
  });

  test("moving to the bucket it already has changes nothing", () => {
    const beads = apply(mapOf(bead("a", { labels: ["b-home", "x"] })), { op: "bucket", id: "a", bucket: "b-home" });
    expect(beads.get("a")?.labels).toEqual(["b-home", "x"]);
  });
});
