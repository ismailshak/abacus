import { describe, expect, test } from "bun:test";
import { cssMs } from "../src/ui/lib/flip.ts";

describe("cssMs", () => {
  test("milliseconds pass through and seconds scale by 1000", () => {
    expect(cssMs("120ms", 9)).toBe(120);
    expect(cssMs("0.25s", 9)).toBe(250);
    expect(cssMs("2s", 9)).toBe(2000);
  });

  test("fractions and surrounding whitespace parse", () => {
    expect(cssMs("  1.5ms ", 9)).toBe(1.5);
    expect(cssMs(" 0.5s", 9)).toBe(500);
  });

  test("anything else falls back", () => {
    for (const bad of ["", "   ", "fast", "10", "10px", "ms", "-5ms", "1m s", "var(--x)"]) {
      expect(cssMs(bad, 77)).toBe(77);
    }
  });

  test("the fallback is returned as given, including zero", () => {
    expect(cssMs("nope", 0)).toBe(0);
  });
});
