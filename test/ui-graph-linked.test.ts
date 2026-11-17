import { expect, test } from "bun:test";
import { linkedKinds } from "../src/ui/lib/graph/linked.ts";
import type { GraphEdge } from "../src/ui/lib/graph/model.ts";

const e = (kind: GraphEdge["kind"], from: string, to: string): GraphEdge => ({
  id: `${kind}:${from}>${to}`,
  kind,
  from,
  to,
});

test("links in both directions, ignoring tree edges and other beads' edges", () => {
  const m = linkedKinds(
    [e("blocks", "a", "f"), e("related", "f", "b"), e("child", "f", "c"), e("blocks", "x", "y")],
    "f",
  );
  expect([...m]).toEqual([
    ["a", "blocks"],
    ["b", "related"],
  ]);
});

test("several kinds to one bead: blocks first, then legend order", () => {
  const m = linkedKinds(
    [e("supersedes", "f", "a"), e("related", "f", "a"), e("discovered-from", "f", "b"), e("supersedes", "f", "b")],
    "f",
  );
  expect(m.get("a")).toBe("related");
  expect(m.get("b")).toBe("discovered-from");
  expect(linkedKinds([e("related", "f", "a"), e("blocks", "a", "f")], "f").get("a")).toBe("blocks");
});

test("no focus, no links", () => {
  expect(linkedKinds([e("blocks", "a", "b")], null).size).toBe(0);
});
