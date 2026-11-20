import { describe, expect, mock, test } from "bun:test";

// The module's imports reach rune files (toasts, popup menu) that bun test cannot compile; the decision
// under test is a pure function, so those are stubbed.
mock.module("../src/ui/lib/toasts.svelte.ts", () => ({ showToast: () => 0 }));
mock.module("../src/ui/lib/popup-menu.svelte.ts", () => ({ showPopupMenu: () => undefined }));
const { keepsNativeMenu } = await import("../src/ui/lib/context-menu.ts");

describe("keepsNativeMenu", () => {
  const plain = { defaultPrevented: false, editable: false, selected: false };

  test("a plain right-click gets the app's menu", () => {
    expect(keepsNativeMenu(plain)).toBe(false);
  });

  test("each fact alone keeps the native menu", () => {
    expect(keepsNativeMenu({ ...plain, editable: true })).toBe(true);
    expect(keepsNativeMenu({ ...plain, selected: true })).toBe(true);
    expect(keepsNativeMenu({ ...plain, defaultPrevented: true })).toBe(true);
  });

  test("facts combine", () => {
    expect(keepsNativeMenu({ defaultPrevented: true, editable: true, selected: true })).toBe(true);
  });
});
