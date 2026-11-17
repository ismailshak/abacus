import { describe, expect, test } from "bun:test";
import {
  contrastRatio,
  epicColor,
  fnv1a,
  hslToRgb,
  luminance,
  parseColor,
  toHex,
  type EpicParams,
} from "../src/ui/lib/theme.ts";

const light: EpicParams = { s: 62, l: 66, dark: [20, 20, 23], light: [255, 255, 255] };
const dark: EpicParams = { s: 48, l: 52, dark: [15, 15, 18], light: [255, 255, 255] };

describe("contrast", () => {
  test("black on white is 21, same colour is 1", () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([10, 90, 200], [10, 90, 200])).toBeCloseTo(1, 5);
  });

  test("is symmetric", () => {
    const a = [30, 140, 60] as const;
    const b = [250, 240, 10] as const;
    expect(contrastRatio(a, b)).toBeCloseTo(contrastRatio(b, a), 10);
  });

  test("luminance of white is 1 and of black is 0", () => {
    expect(luminance([255, 255, 255])).toBeCloseTo(1, 5);
    expect(luminance([0, 0, 0])).toBe(0);
  });
});

describe("colour conversion", () => {
  test("hsl to rgb primaries and greys", () => {
    expect(hslToRgb(0, 100, 50)).toEqual([255, 0, 0]);
    expect(hslToRgb(120, 100, 50)).toEqual([0, 255, 0]);
    expect(hslToRgb(240, 100, 50)).toEqual([0, 0, 255]);
    expect(hslToRgb(200, 0, 50)).toEqual([128, 128, 128]);
  });

  test("toHex pads", () => {
    expect(toHex([0, 5, 255])).toBe("#0005ff");
  });

  test("parseColor reads hex and rgb()", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255]);
    expect(parseColor("#17201C")).toEqual([23, 32, 28]);
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
    expect(parseColor("rgba(1 2 3 / 50%)")).toEqual([1, 2, 3]);
    expect(parseColor("hotpink")).toBeNull();
  });
});

describe("epicColor", () => {
  test("is deterministic and ignores case", () => {
    expect(epicColor("Platform", light)).toEqual(epicColor("Platform", light));
    expect(epicColor("PLATFORM", light)).toEqual(epicColor("platform", light));
  });

  test("hash matches known FNV-1a values", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
  });

  test("different epics get different colours (mostly)", () => {
    const names = ["Billing", "Search", "Onboarding", "Reports", "Mobile", "Infra", "Auth", "Growth"];
    const colours = new Set(names.map((n) => epicColor(n, light).bg));
    expect(colours.size).toBeGreaterThanOrEqual(7);
  });

  test("a lighter theme setting gives a lighter tag for the same name", () => {
    for (const name of ["a", "b", "c", "Platform", "Search"]) {
      const bg = parseColor(epicColor(name, light).bg);
      const bgDark = parseColor(epicColor(name, dark).bg);
      expect(luminance(bg!)).toBeGreaterThan(luminance(bgDark!));
    }
  });

  test("text is whichever of dark and light contrasts more", () => {
    for (const params of [light, dark]) {
      for (const name of ["a", "b", "c", "d", "e", "Platform", "Search", "Billing"]) {
        const c = epicColor(name, params);
        const rgb = parseColor(c.bg)!;
        const dk = contrastRatio(rgb, params.dark);
        const lt = contrastRatio(rgb, params.light);
        expect(c.text).toBe(dk >= lt ? "dark" : "light");
        expect(c.ratio).toBeCloseTo(Math.max(dk, lt), 10);
      }
    }
  });

  test("a light tag takes dark text and a dark tag takes light text", () => {
    expect(epicColor("x", { ...light, l: 90 }).text).toBe("dark");
    expect(epicColor("x", { ...dark, l: 12 }).text).toBe("light");
  });

  test("saturation and lightness are clamped", () => {
    expect(() => epicColor("x", { ...light, s: 150, l: 2 })).not.toThrow();
    expect(epicColor("x", { ...light, s: 0, l: 100 }).bg).toMatch(/^#[0-9a-f]{6}$/);
  });
});
