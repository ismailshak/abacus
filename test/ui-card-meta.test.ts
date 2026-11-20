import { describe, expect, test } from "bun:test";
import { META_ORDER, metaTags, type MetaTag } from "../src/ui/lib/card-meta.ts";

const only = (...on: MetaTag[]): Record<MetaTag, boolean> =>
  Object.fromEntries(META_ORDER.map((k) => [k, on.includes(k)])) as Record<MetaTag, boolean>;

describe("metaTags", () => {
  test("shows nothing when nothing is present", () => {
    expect(metaTags(only())).toEqual([]);
  });

  test("shows every kind exactly once when all are present", () => {
    const all = metaTags(only(...META_ORDER));
    expect(all).toHaveLength(META_ORDER.length);
    expect(new Set(all).size).toBe(META_ORDER.length);
  });

  test("bucket comes before epic, and epic before the assignee (the order 9684072 restored)", () => {
    const tags = metaTags(only("who", "epic", "bucket"));
    expect(tags).toEqual(["bucket", "epic", "who"]);
  });

  test("the order does not depend on how the presence flags were listed", () => {
    const a = metaTags({ due: true, who: true, waiting: true, epic: true, bucket: true, fold: true, blocked: true });
    const b = metaTags({ blocked: true, fold: true, bucket: true, epic: true, waiting: true, who: true, due: true });
    expect(a).toEqual(b);
  });

  test("absent kinds are dropped without moving the others", () => {
    const full = metaTags(only(...META_ORDER));
    const without = metaTags(only(...META_ORDER.filter((k) => k !== "epic")));
    expect(without).toEqual(full.filter((k) => k !== "epic"));
  });

  test("blocked and fold lead, due closes", () => {
    const tags = metaTags(only(...META_ORDER));
    expect(tags.slice(0, 2)).toEqual(["blocked", "fold"]);
    expect(tags.at(-1)).toBe("due");
  });
});
