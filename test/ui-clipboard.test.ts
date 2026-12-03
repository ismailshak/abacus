import { afterEach, describe, expect, test } from "bun:test";
import { copyText } from "../src/ui/lib/clipboard.ts";

const g = globalThis as unknown as { navigator?: unknown };
const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setNavigator(value: unknown): void {
  Object.defineProperty(globalThis, "navigator", { value, configurable: true, writable: true });
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "navigator", original);
  else delete g.navigator;
});

describe("copyText", () => {
  test("writes to the clipboard and reports success", async () => {
    const written: string[] = [];
    setNavigator({ clipboard: { writeText: (t: string) => Promise.resolve(void written.push(t)) } });
    expect(await copyText("proj-abc123")).toBe(true);
    expect(written).toEqual(["proj-abc123"]);
  });

  test("reports failure when the clipboard rejects or is missing", async () => {
    setNavigator({ clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
    expect(await copyText("proj-abc123")).toBe(false);
    setNavigator({});
    expect(await copyText("proj-abc123")).toBe(false);
  });
});
