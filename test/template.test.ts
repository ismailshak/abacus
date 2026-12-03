import { describe, expect, test } from "bun:test";
import {
  expandHome,
  fieldValues,
  fillTemplate,
  isMetadataField,
  matchBead,
  matchBeadAll,
  regexError,
  unknownPlaceholders,
  usesGroups,
} from "../src/shared/template.ts";

describe("fillTemplate", () => {
  const m = ["proj-abc-1", "abc", "1"];

  test("groups with :upper and :lower; unmatched groups are empty", () => {
    expect(fillTemplate("{0}|{1:upper}|{2}|{1:lower}|{7}", m)).toBe("proj-abc-1|ABC|1|abc|");
  });

  test("named placeholders fill from `named`; names it lacks are left as written", () => {
    expect(fillTemplate("{id}/{1:upper}/{nope}", m, { id: "proj-1" })).toBe("proj-1/ABC/{nope}");
  });

  test("a value that looks like a placeholder is not expanded again", () => {
    expect(fillTemplate("{title}", [], { title: "{id}" })).toBe("{id}");
  });
});

describe("placeholders", () => {
  test("unknownPlaceholders lists each bad name once; groups are known", () => {
    expect(unknownPlaceholders("{id} {1:upper} {lable} {lable} {2:title}", ["id"])).toEqual(["lable", "2:title"]);
  });

  test("usesGroups", () => {
    expect(usesGroups("a {id}")).toBe(false);
    expect(usesGroups("a {3:lower}")).toBe(true);
  });
});

describe("matchBead", () => {
  const b = { id: "proj-abc-7", external_ref: "gh-42" };

  test("tests the chosen field", () => {
    expect(matchBead(b, "id", "^proj-([a-z]+)-(\\d+)$")).toEqual(["proj-abc-7", "abc", "7"]);
    expect(matchBead(b, "external_ref", "^gh-(\\d+)$")).toEqual(["gh-42", "42"]);
    expect(matchBead(b, "external_ref", "^jx")).toBeNull();
  });

  test("empty field and invalid regex never match", () => {
    expect(matchBead({ id: "x", external_ref: null }, "external_ref", ".*")).toBeNull();
    expect(matchBead(b, "id", "(")).toBeNull();
    expect(typeof regexError("(")).toBe("string");
    expect(regexError("^ok$")).toBeNull();
  });
});

test("expandHome expands only a leading ~", () => {
  expect(expandHome("~", "/h")).toBe("/h");
  expect(expandHome("~/bin/x", "/h")).toBe("/h/bin/x");
  expect(expandHome("~x/bin", "/h")).toBe("~x/bin");
  expect(expandHome("/a/~/b", "/h")).toBe("/a/~/b");
});

describe("metadata fields", () => {
  const b = {
    id: "x-1",
    external_ref: null,
    metadata: { refs: ["r-1", "", 7, "r-2"], one: "r-3", n: 4, empty: [] as unknown[] },
  };

  test("isMetadataField needs a key after the prefix", () => {
    expect(isMetadataField("metadata.refs")).toBe(true);
    expect(isMetadataField("metadata.")).toBe(false);
    expect(isMetadataField("external_ref")).toBe(false);
  });

  test("fieldValues: array elements that are non-empty strings, a string, or nothing", () => {
    expect(fieldValues(b, "metadata.refs")).toEqual(["r-1", "r-2"]);
    expect(fieldValues(b, "metadata.one")).toEqual(["r-3"]);
    expect(fieldValues(b, "metadata.n")).toEqual([]);
    expect(fieldValues(b, "metadata.empty")).toEqual([]);
    expect(fieldValues(b, "metadata.missing")).toEqual([]);
    expect(fieldValues(b, "metadata.constructor")).toEqual([]);
    expect(fieldValues({ id: "x", external_ref: null }, "metadata.refs")).toEqual([]);
  });

  test("matchBeadAll gives one match per matching element; matchBead the first", () => {
    expect(matchBeadAll(b, "metadata.refs", "^r-(\\d)$")).toEqual([
      ["r-1", "1"],
      ["r-2", "2"],
    ]);
    expect(matchBead(b, "metadata.refs", "^r-(\\d)$")).toEqual(["r-1", "1"]);
    expect(matchBeadAll(b, "metadata.refs", "^zz")).toEqual([]);
    expect(matchBeadAll(b, "metadata.refs", "(")).toEqual([]);
  });
});
