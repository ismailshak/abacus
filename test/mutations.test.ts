import { describe, expect, test } from "bun:test";
import {
  bucketsEditable,
  bucketsOf,
  descendantIds,
  indexGraph,
  isBucketLabel,
  openBlockers,
} from "../src/shared/graph.ts";
import {
  applyMutation,
  checkMutation,
  localDateToIso,
  parseMutation,
  type MutationContext,
} from "../src/shared/mutations.ts";
import type { Bead, Mutation } from "../src/shared/types.ts";
import { bead, ID_BUCKETS, LABEL_BUCKETS } from "./support/fakes.ts";

const ctx: MutationContext = {
  statuses: ["open", "in_progress", "closed", "review"],
  buckets: LABEL_BUCKETS,
  me: "me",
  now: () => "2026-06-01T12:00:00Z",
};

const graph = () =>
  new Map<string, Bead>(
    [
      bead("t-1", { labels: ["b-work", "x"] }),
      bead("t-2", { dependencies: [{ depends_on_id: "t-1", type: "blocks" }] }),
      bead("t-1.1", { parent: "t-1", status: "closed", closed_at: "2026-01-01T00:00:00Z", close_reason: "done" }),
    ].map((b) => [b.id, b]),
  );

function apply(m: Mutation): Map<string, Bead> {
  const g = graph();
  applyMutation(g, m, ctx);
  return g;
}

describe("parseMutation", () => {
  test("accepts well-formed bodies", () => {
    expect(parseMutation({ op: "priority", id: "t-1", priority: 0, mutationId: "m" })).toMatchObject({
      op: "priority",
    });
    expect(parseMutation({ op: "due", id: "t-1", date: null })).toMatchObject({ op: "due" });
    expect(parseMutation({ op: "text", id: "t-1", field: "notes", value: "", base: "" })).toMatchObject({ op: "text" });
  });

  test.each([
    [null],
    [{ op: "priority", id: "t-1", priority: 5 }],
    [{ op: "priority", id: "t-1", priority: 1.5 }],
    [{ op: "text", id: "t-1", field: "owner", value: "", base: "" }],
    [{ op: "text", id: "t-1", field: "notes", value: "x" }],
    [{ op: "due", id: "t-1", date: "2026-02-30" }],
    [{ op: "due", id: "t-1", date: "tomorrow" }],
    [{ op: "labels", id: "t-1", add: "x" }],
    [{ op: "nope", id: "t-1" }],
    [{ op: "status", status: "open" }],
    [{ op: "status", id: "t-1", status: "open", mutationId: "" }],
  ])("rejects %j", (body) => {
    expect(parseMutation(body)).toMatchObject({ code: "invalid" });
  });
});

describe("checkMutation", () => {
  const check = (m: Mutation) => checkMutation(m, graph(), ctx);
  test("unknown beads are not_found", () => {
    expect(check({ op: "priority", id: "t-9", priority: 1 })?.code).toBe("not_found");
    expect(check({ op: "dep-add", id: "t-1", dependsOn: "t-9" })?.code).toBe("not_found");
  });
  test("rules", () => {
    expect(check({ op: "status", id: "t-1", status: "review" })).toBeNull();
    expect(check({ op: "status", id: "t-1", status: "bogus" })?.code).toBe("invalid");
    expect(check({ op: "text", id: "t-1", field: "title", value: " ", base: "t-1" })?.code).toBe("invalid");
    expect(check({ op: "text", id: "t-1", field: "title", value: "x", base: "old" })).toMatchObject({
      code: "conflict",
      current: { id: "t-1" },
    });
    expect(check({ op: "bucket", id: "t-1", bucket: "home" })?.code).toBe("invalid");
    expect(check({ op: "bucket", id: "t-1", bucket: "b-" })?.code).toBe("invalid");
    expect(check({ op: "bucket", id: "t-1", bucket: "b-home" })).toBeNull();
    expect(check({ op: "labels", id: "t-1", add: ["b-home"] })?.code).toBe("invalid");
    expect(check({ op: "labels", id: "t-1", add: ["a,b"] })?.code).toBe("invalid");
    expect(check({ op: "labels", id: "t-1", add: ["a b"] })?.code).toBe("invalid");
    expect(check({ op: "labels", id: "t-1" })?.code).toBe("invalid");
    expect(check({ op: "dep-add", id: "t-1", dependsOn: "t-1" })?.code).toBe("invalid");
    expect(check({ op: "dep-add", id: "t-1", dependsOn: "t-2", type: "parent-child" })?.code).toBe("invalid");
    expect(check({ op: "dep-remove", id: "t-1", dependsOn: "t-2" })?.code).toBe("invalid");
    expect(check({ op: "dep-remove", id: "t-2", dependsOn: "t-1" })).toBeNull();
    expect(check({ op: "assignee", id: "t-1", assignee: "a\nb" })?.code).toBe("invalid");
  });
});

describe("applyMutation", () => {
  test("does not mutate bead objects", () => {
    const g = graph();
    const before = g.get("t-1");
    applyMutation(g, { op: "priority", id: "t-1", priority: 0 }, ctx);
    expect(before?.priority).toBe(2);
    expect(g.get("t-1")?.priority).toBe(0);
  });

  test("status", () => {
    expect(apply({ op: "status", id: "t-1", status: "in_progress" }).get("t-1")).toMatchObject({
      status: "in_progress",
      assignee: "me",
      started_at: "2026-06-01T12:00:00Z",
    });
    expect(apply({ op: "status", id: "t-1", status: "closed", reason: "ok" }).get("t-1")).toMatchObject({
      closed_at: "2026-06-01T12:00:00Z",
      close_reason: "ok",
    });
    expect(apply({ op: "status", id: "t-1.1", status: "open" }).get("t-1.1")).toMatchObject({
      status: "open",
      closed_at: null,
      close_reason: null,
    });
  });

  test("fields, labels and dependencies", () => {
    expect(apply({ op: "text", id: "t-1", field: "notes", value: "n", base: "" }).get("t-1")?.notes).toBe("n");
    expect(apply({ op: "assignee", id: "t-1", assignee: "" }).get("t-1")?.assignee).toBeNull();
    expect(apply({ op: "due", id: "t-1", date: "2026-12-01" }).get("t-1")?.due_at).toBe(localDateToIso("2026-12-01"));
    expect(apply({ op: "bucket", id: "t-1", bucket: "b-home" }).get("t-1")?.labels).toEqual(["b-home", "x"]);
    expect(apply({ op: "labels", id: "t-1", add: ["a"], remove: ["x"] }).get("t-1")?.labels).toEqual(["a", "b-work"]);
    expect(apply({ op: "dep-add", id: "t-1", dependsOn: "t-2", type: "related" }).get("t-1")?.dependencies).toEqual([
      { depends_on_id: "t-2", type: "related" },
    ]);
    expect(apply({ op: "dep-remove", id: "t-2", dependsOn: "t-1" }).get("t-2")?.dependencies).toEqual([]);
  });

  test("delete", () => {
    expect(
      [...apply({ op: "delete", id: "t-1" }).values()].map((b) => [b.id, b.parent, b.dependencies.length]),
    ).toEqual([
      ["t-2", null, 0],
      ["t-1.1", null, 0],
    ]);
    expect([...apply({ op: "delete", id: "t-1", withChildren: true }).keys()]).toEqual(["t-2"]);
  });
});

describe("dates", () => {
  test("a calendar date becomes local midnight in UTC, second precision", () => {
    const iso = localDateToIso("2026-12-01");
    expect(iso).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    expect(new Date(iso).getDate()).toBe(1);
    expect(new Date(iso).getHours()).toBe(0);
  });
});

describe("graph helpers", () => {
  test("index, descendants, blockers, buckets", () => {
    const g = graph();
    g.set("t-1.1.1", bead("t-1.1.1", { parent: "t-1.1" }));
    const idx = indexGraph(g.values());
    expect(idx.children.get("t-1")).toEqual(["t-1.1"]);
    expect(idx.dependents.get("t-1")).toEqual(["t-2"]);
    expect(descendantIds("t-1", idx.children)).toEqual(["t-1.1", "t-1.1.1"]);
    expect(openBlockers(g.get("t-2") as Bead, g)).toEqual(["t-1"]);
    expect(bucketsOf(g.get("t-1") as Bead, LABEL_BUCKETS)).toEqual(["b-work"]);
  });
});

describe("buckets from the id", () => {
  const ids = (id: string) => bucketsOf({ id, labels: ["b-x"] }, ID_BUCKETS);

  test("the default match takes everything before the last hyphen", () => {
    expect(ids("home-lab-1")).toEqual(["home-lab"]);
    expect(ids("transit-P3a_1")).toEqual(["transit"]);
    expect(ids("transit-P4_1.2")).toEqual(["transit"]);
    expect(ids("nohyphen")).toEqual([]);
  });

  test("a custom match picks capture group 1", () => {
    expect(bucketsOf({ id: "proj-ao8.34", labels: [] }, { ...ID_BUCKETS, match: "^([a-z]+)-" })).toEqual(["proj"]);
  });

  test("no label is a bucket label, and buckets are read-only", () => {
    expect(isBucketLabel("b-x", ID_BUCKETS)).toBe(false);
    expect(bucketsEditable(ID_BUCKETS)).toBe(false);
    expect(bucketsEditable(LABEL_BUCKETS)).toBe(true);
  });

  test("the bucket op is invalid and the labels op accepts any label", () => {
    const idCtx = { ...ctx, buckets: ID_BUCKETS };
    const g = graph();
    expect(checkMutation({ op: "bucket", id: "t-1", bucket: "b-home" }, g, idCtx)?.code).toBe("invalid");
    expect(checkMutation({ op: "labels", id: "t-1", add: ["b-home"] }, g, idCtx)).toBeNull();
  });
});

describe("label buckets with an empty prefix", () => {
  const empty = { ...LABEL_BUCKETS, prefix: "" };

  test("no label is a bucket, none is editable", () => {
    expect(bucketsOf({ id: "x-1", labels: ["a", "b"] }, empty)).toEqual([]);
    expect(isBucketLabel("a", empty)).toBe(false);
    expect(bucketsEditable(empty)).toBe(false);
  });

  test("the bucket op is invalid and the labels op accepts any label", () => {
    const g = graph();
    expect(checkMutation({ op: "bucket", id: "t-1", bucket: "home" }, g, { ...ctx, buckets: empty })?.code).toBe(
      "invalid",
    );
    expect(checkMutation({ op: "labels", id: "t-1", add: ["home"] }, g, { ...ctx, buckets: empty })).toBeNull();
  });
});
