import { describe, expect, test } from "bun:test";
import type { LinkRule } from "../src/shared/types.ts";
import { fillTemplate } from "../src/shared/template.ts";
import { linkFor, linksFor } from "../src/ui/lib/links.ts";

const RULES: LinkRule[] = [
  {
    from: "id",
    match: "^proj-([a-z]+)-(\\d+)$",
    url: "https://tracker.example/browse/{1:upper}-{2}",
    label: "{1:upper}-{2}",
  },
  { from: "external_ref", match: "^gh-(\\d+)$", url: "https://git.example/issues/{1}" },
  { from: "external_ref", match: "^([A-Z]+-\\d+)$", url: "https://tracker.example/browse/{1}" },
  { from: "id", match: "(", url: "https://broken.example/{0}" },
];

describe("fillTemplate", () => {
  test("groups, case filters, unknown groups empty", () => {
    const m = ["proj-abc-1", "abc", "1"];
    expect(fillTemplate("{0}|{1:upper}|{2}|{1:lower}|{7}", m)).toBe("proj-abc-1|ABC|1|abc|");
  });
});

describe("linksFor", () => {
  test("matches the id with a capture template", () => {
    expect(linkFor({ id: "proj-sreng-123", external_ref: null }, RULES)).toMatchObject({
      url: "https://tracker.example/browse/SRENG-123",
      label: "SRENG-123",
    });
  });

  test("matches external_ref; label defaults to the whole match", () => {
    expect(linkFor({ id: "w-1", external_ref: "gh-42" }, RULES)).toMatchObject({
      url: "https://git.example/issues/42",
      label: "gh-42",
    });
  });

  test("all links in rule order without duplicate urls; invalid regexes skipped", () => {
    const links = linksFor({ id: "proj-sreng-9", external_ref: "SRENG-9" }, RULES);
    expect(links.map((l) => l.url)).toEqual(["https://tracker.example/browse/SRENG-9"]);
    expect(linksFor({ id: "w-1", external_ref: null }, RULES)).toEqual([]);
  });
});
