import { describe, expect, test } from "bun:test";
import { FALLBACK_TYPE_ICON, showTypeOnCard, TYPE_ICONS, typeIcon } from "../src/ui/lib/type-icons.ts";

const BUILT_IN = ["bug", "feature", "task", "epic", "chore", "decision", "spike", "story", "milestone"];

describe("typeIcon", () => {
  test("every built-in type has its own icon", () => {
    for (const t of BUILT_IN) {
      expect(typeIcon(t)).toBe(TYPE_ICONS[t] as (typeof TYPE_ICONS)[string]);
      expect(typeIcon(t)).not.toBe(FALLBACK_TYPE_ICON);
      expect(typeIcon(t).paths.length).toBeGreaterThan(0);
    }
  });

  test("a custom or unknown type gets the neutral fallback", () => {
    expect(typeIcon("incident")).toBe(FALLBACK_TYPE_ICON);
    expect(typeIcon("")).toBe(FALLBACK_TYPE_ICON);
    expect(typeIcon("toString")).toBe(FALLBACK_TYPE_ICON);
  });
});

describe("showTypeOnCard", () => {
  test("task is hidden on cards, every other type is shown", () => {
    expect(showTypeOnCard("task")).toBe(false);
    for (const t of BUILT_IN.filter((x) => x !== "task")) expect(showTypeOnCard(t)).toBe(true);
    expect(showTypeOnCard("incident")).toBe(true);
  });
});
