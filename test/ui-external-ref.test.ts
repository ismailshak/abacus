import { describe, expect, test } from "bun:test";
import type { LinkRule } from "../src/shared/types.ts";
import { externalRefMarker } from "../src/ui/lib/external-ref.ts";

const RULES: LinkRule[] = [
  { from: "id", match: "^ab-(\\d+)$", url: "https://id.example/{1}", label: "ID {1}" },
  { from: "external_ref", match: "^gh-(\\d+)$", url: "https://github.com/acme/app/issues/{1}", label: "#{1}" },
  { from: "external_ref", match: "^gh-(\\d+)$", url: "https://other.example/{1}" },
];

describe("externalRefMarker", () => {
  test("label and url come from the first matching external_ref rule", () => {
    expect(externalRefMarker({ id: "ab-1", external_ref: "gh-9" }, RULES)).toEqual({
      label: "#9",
      url: "https://github.com/acme/app/issues/9",
      raw: "gh-9",
    });
  });

  test("a reference no rule matches gets the generic label and no url", () => {
    expect(externalRefMarker({ id: "ab-1", external_ref: "zz-3" }, RULES)).toEqual({ label: "external", raw: "zz-3" });
    expect(externalRefMarker({ id: "ab-1", external_ref: "gh-9" }, [])).toEqual({ label: "external", raw: "gh-9" });
  });

  test("no external_ref means no marker, even when an id rule links the bead", () => {
    expect(externalRefMarker({ id: "ab-1", external_ref: null }, RULES)).toBeNull();
    expect(externalRefMarker({ id: "ab-1", external_ref: "" }, RULES)).toBeNull();
    expect(externalRefMarker({ id: "ab-1", external_ref: "  " }, RULES)).toBeNull();
  });

  test("id rules never supply the label or url of a marker", () => {
    expect(externalRefMarker({ id: "ab-1", external_ref: "ab-1" }, RULES)).toEqual({ label: "external", raw: "ab-1" });
  });
});
