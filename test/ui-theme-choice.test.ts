import { describe, expect, test } from "bun:test";
import { describeScheme, isScheme, nextScheme, parseCookies, serializeCookie } from "../src/shared/theme-choice.ts";

describe("theme choice cookies", () => {
  test("parseCookies reads pairs, trims, decodes and skips malformed ones", () => {
    expect(parseCookies("a=1; abacus-theme=cv%20ent;  b = 2 ;junk; =x; bad=%E0%A4%A")).toEqual({
      a: "1",
      "abacus-theme": "cv ent",
      b: "2",
    });
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies("a=1; a=2")).toEqual({ a: "1" });
  });

  test("serializeCookie sets a year-long Lax cookie on / and clears with null", () => {
    expect(serializeCookie("abacus-theme", "iceberg")).toBe(
      "abacus-theme=iceberg; path=/; SameSite=Lax; max-age=31536000",
    );
    expect(serializeCookie("abacus-theme", "a b")).toContain("a%20b");
    expect(serializeCookie("abacus-scheme", null)).toBe("abacus-scheme=; path=/; SameSite=Lax; max-age=0");
  });

  test("serialize then parse round-trips", () => {
    const set = serializeCookie("abacus-theme", "x y").split(";")[0];
    expect(parseCookies(set)["abacus-theme"]).toBe("x y");
  });

  test("scheme helpers", () => {
    expect(isScheme("dark")).toBe(true);
    expect(isScheme("blue")).toBe(false);
    expect(isScheme(undefined)).toBe(false);
    expect(nextScheme("system")).toBe("light");
    expect(nextScheme("light")).toBe("dark");
    expect(nextScheme("dark")).toBe("system");
  });
});

describe("describeScheme", () => {
  test("names light and dark, and says which side system resolves to", () => {
    expect(describeScheme("light", true)).toBe("Light");
    expect(describeScheme("dark", false)).toBe("Dark");
    expect(describeScheme("system", true)).toBe("System (dark)");
    expect(describeScheme("system", false)).toBe("System (light)");
  });
});
