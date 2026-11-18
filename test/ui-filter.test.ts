import { describe, expect, test } from "bun:test";
import type { Bead, LinkRule } from "../src/shared/types.ts";
import {
  NO_ASSIGNEE,
  NO_BUCKET,
  beadMatcher,
  emptyFilter,
  facetCounts,
  filterFromParams,
  filterToParams,
  highlight,
  isFilterActive,
  matchBead,
  matchesTerms,
  parseTerms,
  plainText,
  snippetFor,
  type FilterContext,
  type FilterState,
} from "../src/ui/lib/filter.ts";
import { bead, ID_BUCKETS, LABEL_BUCKETS } from "./support/fakes.ts";

const LINKS: LinkRule[] = [{ from: "external_ref", match: "^TRACK-(\\d+)$", url: "https://tracker.example/{1}" }];
const ctxFor = (beads: Bead[]): FilterContext => ({
  byId: new Map(beads.map((b) => [b.id, b])),
  buckets: LABEL_BUCKETS,
  links: LINKS,
});
const filter = (over: Partial<FilterState> = {}): FilterState => ({ ...emptyFilter(), ...over });
/** Ids of the beads that pass the filter. */
const passing = (beads: Bead[], f: Partial<FilterState>) =>
  beads.filter(beadMatcher(filter(f), ctxFor(beads))).map((b) => b.id);
const marked = (parts: { text: string; mark: boolean }[]) => parts.filter((p) => p.mark).map((p) => p.text);
const joined = (parts: { text: string }[]) => parts.map((p) => p.text).join("");

describe("search terms", () => {
  test("lower-cased, split on any whitespace, empties dropped", () => {
    expect(parseTerms("  Fix\tthe\n  BUG ")).toEqual(["fix", "the", "bug"]);
    expect(parseTerms("   ")).toEqual([]);
  });

  test("a blank query is not an active filter; any facet is", () => {
    expect(isFilterActive(filter({ query: "  " }))).toBe(false);
    expect(isFilterActive(filter({ query: "x" }))).toBe(true);
    expect(isFilterActive(filter({ linked: true }))).toBe(true);
    expect(isFilterActive(filter({ priorities: [0] }))).toBe(true);
    expect(isFilterActive(filter({ types: ["bug"] }))).toBe(true);
  });
});

describe("search matching", () => {
  test("every term must match (AND), case-insensitively", () => {
    const b = bead("w-1", { title: "Rotate the Vault token" });
    expect(matchesTerms(b, parseTerms("VAULT rotate"))).toBe(true);
    expect(matchesTerms(b, parseTerms("vault expire"))).toBe(false);
    expect(matchesTerms(b, [])).toBe(true);
  });

  test("hits in the id, title and each body field", () => {
    const b = bead("w-abc", {
      title: "title",
      description: "in description",
      design: "in design",
      acceptance_criteria: "in acceptance",
      notes: "in notes",
    });
    for (const t of ["w-abc", "title", "description", "design", "acceptance", "notes"])
      expect(matchesTerms(b, [t])).toBe(true);
    expect(matchesTerms(b, ["elsewhere"])).toBe(false);
  });

  test("terms may match across different fields", () => {
    const b = bead("w-1", { title: "Upgrade cluster", notes: "blocked on Terraform" });
    expect(matchesTerms(b, parseTerms("cluster terraform"))).toBe(true);
  });
});

describe("facets", () => {
  test("epic keeps every descendant through the parent chain, not the epic itself", () => {
    const beads = [
      bead("epic", { issue_type: "epic" }),
      bead("task", { parent: "epic" }),
      bead("sub", { parent: "task" }),
      bead("other"),
    ];
    expect(passing(beads, { epics: ["epic"] })).toEqual(["task", "sub"]);
  });

  test("a parent cycle does not loop", () => {
    const beads = [bead("a", { parent: "b" }), bead("b", { parent: "a" })];
    expect(passing(beads, { epics: ["a"] })).toEqual([]);
  });

  test("bucket matches the bucket label, and No bucket matches beads without one", () => {
    const beads = [bead("work"), bead("home", { labels: ["b-home"] }), bead("none", { labels: ["ui"] })];
    expect(passing(beads, { buckets: ["b-home"] })).toEqual(["home"]);
    expect(passing(beads, { buckets: [NO_BUCKET] })).toEqual(["none"]);
    expect(passing(beads, { buckets: ["b-home", NO_BUCKET] })).toEqual(["home", "none"]);
  });

  test("labels, priority and linked", () => {
    const beads = [
      bead("a", { labels: ["b-work", "ui"], priority: 0, external_ref: "TRACK-7" }),
      bead("b", { labels: ["api"], priority: 1, external_ref: "other" }),
      bead("c", { priority: 3 }),
    ];
    expect(passing(beads, { labels: ["ui", "api"] })).toEqual(["a", "b"]);
    expect(passing(beads, { priorities: [1, 3] })).toEqual(["b", "c"]);
    expect(passing(beads, { linked: true })).toEqual(["a"]);
  });

  test("issue type, OR inside the facet", () => {
    const beads = [bead("a", { issue_type: "bug" }), bead("b", { issue_type: "feature" }), bead("c")];
    expect(passing(beads, { types: ["bug"] })).toEqual(["a"]);
    expect(passing(beads, { types: ["bug", "feature"] })).toEqual(["a", "b"]);
  });

  test("assignee by name or Unassigned", () => {
    const beads = [bead("mine", { assignee: "Me Myself" }), bead("theirs", { assignee: "Sam" }), bead("free")];
    expect(passing(beads, { assignees: ["Me Myself"] })).toEqual(["mine"]);
    expect(passing(beads, { assignees: [NO_ASSIGNEE] })).toEqual(["free"]);
    expect(passing(beads, { assignees: ["Sam", NO_ASSIGNEE] })).toEqual(["theirs", "free"]);
  });

  test("different facets AND, values within one OR, and the search applies too", () => {
    const beads = [
      bead("a", { priority: 0, labels: ["b-home"], title: "deploy" }),
      bead("b", { priority: 1, labels: ["b-home"], title: "deploy" }),
      bead("c", { priority: 0, labels: ["b-work"], title: "deploy" }),
      bead("d", { priority: 0, labels: ["b-home"], title: "review" }),
    ];
    expect(passing(beads, { priorities: [0, 1], buckets: ["b-home"], query: "deploy" })).toEqual(["a", "b"]);
  });

  test("matchBead can leave one facet out", () => {
    const b = bead("a", { priority: 4 });
    const f = filter({ priorities: [0] });
    expect(matchBead(b, f, ctxFor([b]))).toBe(false);
    expect(matchBead(b, f, ctxFor([b]), "priority")).toBe(true);
  });
});

describe("highlight", () => {
  test("marks every hit case-insensitively and keeps the original text", () => {
    const parts = highlight("Fix the fixture", ["fix"]);
    expect(parts).toEqual([
      { text: "Fix", mark: true },
      { text: " the ", mark: false },
      { text: "fix", mark: true },
      { text: "ture", mark: false },
    ]);
  });

  test("longer terms win over their prefixes; regex characters are literal", () => {
    expect(marked(highlight("Fixture fix", ["fix", "fixture"]))).toEqual(["Fixture", "fix"]);
    expect(marked(highlight("a.b and axb", ["a.b"]))).toEqual(["a.b"]);
  });

  test("no terms: one plain segment", () => {
    expect(highlight("Title", [])).toEqual([{ text: "Title", mark: false }]);
  });
});

describe("snippet", () => {
  test("nothing when the id or title explains every term", () => {
    const b = bead("w-9", { title: "Vault token", description: "rotate the vault token" });
    expect(snippetFor(b, ["vault"])).toBeNull();
    expect(snippetFor(b, ["w-9"])).toBeNull();
    expect(snippetFor(b, [])).toBeNull();
  });

  test("first body field with a hit, all terms marked", () => {
    const b = bead("w-1", {
      title: "Vault",
      description: "nothing here",
      design: "use a lease for the vault token",
      notes: "token notes",
    });
    const s = snippetFor(b, ["vault", "token"]);
    expect(s?.field).toBe("design");
    expect(s?.label).toBe("Design");
    expect(marked(s?.parts ?? [])).toEqual(["vault", "token"]);
  });

  test("strips markdown", () => {
    expect(plainText("## Plan\n- **Bold** `code` [the docs](http://x)\n> quoted")).toBe(
      "Plan Bold code the docs quoted",
    );
    const s = snippetFor(bead("w-1", { notes: "See [the **widget** docs](http://x)" }), ["widget"]);
    expect(joined(s?.parts ?? [])).toBe("See the widget docs");
  });

  test("a window of about 90 characters around a hit deep in the text", () => {
    const filler = "lorem ipsum dolor sit amet ".repeat(10);
    const s = snippetFor(bead("w-1", { description: `${filler}NEEDLE ${filler}` }), ["needle"]);
    const text = joined(s?.parts ?? []);
    expect(text.startsWith("…")).toBe(true);
    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeLessThanOrEqual(92);
    expect(text.indexOf("NEEDLE")).toBeLessThan(30);
  });
});

describe("facet counts", () => {
  const beads = [
    bead("a", { labels: ["b-home", "ui"], priority: 1, assignee: "Sam", external_ref: "TRACK-1", issue_type: "bug" }),
    bead("b", { labels: ["b-home"], priority: 2, issue_type: "bug" }),
    bead("c", { labels: ["b-work", "api"], priority: 1, issue_type: "feature" }),
  ];
  const counts = facetCounts(beads, filter({ buckets: ["b-home"], priorities: [1] }), ctxFor(beads));

  test("each facet is counted against the other filters only", () => {
    expect(counts.priorities).toEqual(
      new Map([
        [1, 1],
        [2, 1],
      ]),
    );
    expect(counts.buckets).toEqual(
      new Map([
        ["b-home", 1],
        ["b-work", 1],
      ]),
    );
  });

  test("every option seen gets a key, even at zero; buckets are not labels", () => {
    expect(counts.labels).toEqual(
      new Map([
        ["ui", 1],
        ["api", 0],
      ]),
    );
    expect(counts.assignees).toEqual(
      new Map([
        ["Sam", 1],
        [NO_ASSIGNEE, 0],
      ]),
    );
    expect(counts.linked).toBe(1);
    expect(counts.types).toEqual(
      new Map([
        ["bug", 1],
        ["feature", 0],
      ]),
    );
  });
});

describe("URL state", () => {
  const ctx = { me: "Me Myself", buckets: LABEL_BUCKETS };

  test("round trip through the query string", () => {
    const f = filter({
      query: "vault token",
      epics: ["w-1", "w-2"],
      buckets: ["b-home", NO_BUCKET],
      labels: ["ui"],
      types: ["bug", "spike"],
      priorities: [3, 0],
      assignees: ["Me Myself", NO_ASSIGNEE, "Sam"],
      linked: true,
    });
    const qs = filterToParams(f, "", ctx).toString();
    expect(qs).toBe(
      "q=vault+token&epic=w-1&epic=w-2&bucket=b-home&bucket=none&label=ui&type=bug&type=spike&priority=0&priority=3&assignee=me&assignee=none&assignee=Sam&linked=1",
    );
    expect(filterFromParams(qs, ctx)).toEqual({ ...f, priorities: [0, 3] });
  });

  test("an empty filter writes nothing and keeps other params", () => {
    expect(filterToParams(emptyFilter(), "", ctx).toString()).toBe("");
    expect(filterToParams(emptyFilter(), "?view=compact&q=old&linked=1", ctx).toString()).toBe("view=compact");
    expect(filterToParams(filter({ query: "new" }), "?view=compact&q=old", ctx).toString()).toBe("view=compact&q=new");
  });

  test("invalid values are dropped quietly, duplicates collapse", () => {
    const f = filterFromParams(
      "?bucket=home&bucket=b-home&bucket=b-home&label=b-home&label=ui&priority=9&priority=x&priority=2&linked=yes&epic=&other=1",
      ctx,
    );
    expect(f).toEqual(filter({ buckets: ["b-home"], labels: ["ui"], priorities: [2] }));
  });

  test("from the id, ?bucket= keeps any value and ?label= keeps every value", () => {
    const idCtx = { me: "", buckets: ID_BUCKETS };
    expect(filterFromParams("?bucket=transit&bucket=none&label=b-home&label=ui", idCtx)).toEqual(
      filter({ buckets: ["transit", NO_BUCKET], labels: ["b-home", "ui"] }),
    );
  });

  test("with an empty prefix, ?bucket= keeps nothing and ?label= keeps every value", () => {
    const emptyCtx = { me: "", buckets: { ...LABEL_BUCKETS, prefix: "" } };
    expect(filterFromParams("?bucket=home&label=home&label=ui", emptyCtx)).toEqual(filter({ labels: ["home", "ui"] }));
  });

  test("assignee=me needs a configured me", () => {
    expect(filterFromParams("?assignee=me", { me: "", buckets: LABEL_BUCKETS }).assignees).toEqual([]);
  });
});

describe("buckets from the id", () => {
  const beads = [
    bead("transit-P4_1", { labels: ["b-x", "ui"] }),
    bead("transit-P3a_1", { labels: [] }),
    bead("home-lab-1", { labels: [] }),
    bead("nohyphen", { labels: [] }),
  ];
  const ctx: FilterContext = { ...ctxFor(beads), buckets: ID_BUCKETS };
  const ids = (over: Partial<FilterState>) => beads.filter((b) => matchBead(b, filter(over), ctx)).map((b) => b.id);

  test("the bucket filter and its counts use the id key", () => {
    expect(ids({ buckets: ["transit"] })).toEqual(["transit-P4_1", "transit-P3a_1"]);
    expect(ids({ buckets: ["home-lab"] })).toEqual(["home-lab-1"]);
    expect(ids({ buckets: [NO_BUCKET] })).toEqual(["nohyphen"]);
    const counts = facetCounts(beads, filter(), ctx);
    expect(counts.buckets).toEqual(
      new Map([
        ["transit", 2],
        ["home-lab", 1],
        [NO_BUCKET, 1],
      ]),
    );
  });

  test("every label is a free label", () => {
    expect(facetCounts(beads, filter(), ctx).labels).toEqual(
      new Map([
        ["b-x", 1],
        ["ui", 1],
      ]),
    );
  });
});
