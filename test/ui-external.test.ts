import { describe, expect, test } from "bun:test";
import { isWebUrl, shouldIntercept, type ClickInfo } from "../src/ui/lib/external.ts";

const base: ClickInfo = {
  href: "https://example.com/x",
  target: "_blank",
  button: 0,
  defaultPrevented: false,
  sameOrigin: false,
};

describe("isWebUrl", () => {
  test("accepts http and https only", () => {
    expect(isWebUrl("https://a.com/b?c=1")).toBe(true);
    expect(isWebUrl("http://a.com")).toBe(true);
    for (const u of ["mailto:a@b.c", "file:///etc/passwd", "javascript:alert(1)", "ftp://a.com", "", "https://a b"]) {
      expect(isWebUrl(u)).toBe(false);
    }
  });
});

describe("shouldIntercept", () => {
  test("intercepts a _blank web link", () => expect(shouldIntercept(base)).toBe(true));
  test("intercepts a cross-origin link without a target", () =>
    expect(shouldIntercept({ ...base, target: null })).toBe(true));
  test("leaves same-origin in-app links alone", () =>
    expect(shouldIntercept({ ...base, target: null, sameOrigin: true })).toBe(false));
  test("intercepts a same-origin _blank link", () => expect(shouldIntercept({ ...base, sameOrigin: true })).toBe(true));
  test("leaves non-web schemes alone", () => {
    expect(shouldIntercept({ ...base, href: "mailto:a@b.c" })).toBe(false);
    expect(shouldIntercept({ ...base, href: null })).toBe(false);
  });
  test("leaves middle clicks and handled clicks alone", () => {
    expect(shouldIntercept({ ...base, button: 1 })).toBe(false);
    expect(shouldIntercept({ ...base, defaultPrevented: true })).toBe(false);
  });
});
