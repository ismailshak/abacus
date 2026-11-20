import { describe, expect, test } from "bun:test";
import { FALLBACK_TYPE_ICON, showTypeOnCard, TYPE_ICONS, typeIcon } from "../src/ui/lib/type-icons.ts";

describe("typeIcon", () => {
  test("a type with an icon gets its own; a custom or unknown type gets the neutral fallback", () => {
    const known = Object.keys(TYPE_ICONS)[0] ?? "";
    expect(typeIcon(known)).toBe(TYPE_ICONS[known] as (typeof TYPE_ICONS)[string]);
    expect(typeIcon(known)).not.toBe(FALLBACK_TYPE_ICON);
    expect(typeIcon("no-such-type")).toBe(FALLBACK_TYPE_ICON);
    expect(typeIcon("")).toBe(FALLBACK_TYPE_ICON);
    expect(typeIcon("toString")).toBe(FALLBACK_TYPE_ICON);
  });
});

describe("showTypeOnCard", () => {
  test("an unknown type is shown", () => {
    expect(showTypeOnCard("no-such-type")).toBe(true);
  });
});
