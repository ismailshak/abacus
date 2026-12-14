import { describe, expect, test } from "bun:test";
import { closeReason } from "../src/ui/lib/bead-info.ts";

describe("closeReason", () => {
  test("returns the reason of a closed bead", () => {
    expect(closeReason({ status: "closed", close_reason: "shipped in v2" })).toBe("shipped in v2");
  });

  test("returns null for an open bead, even with a stale reason", () => {
    expect(closeReason({ status: "open", close_reason: "shipped" })).toBeNull();
  });

  test("returns null for a missing or blank reason", () => {
    expect(closeReason({ status: "closed", close_reason: null })).toBeNull();
    expect(closeReason({ status: "closed", close_reason: "  " })).toBeNull();
  });

  test("returns null for the placeholder recorded when no reason was given", () => {
    expect(closeReason({ status: "closed", close_reason: "Closed" })).toBeNull();
  });
});
