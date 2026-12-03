import { describe, expect, test } from "bun:test";
import type { LinkRule } from "../src/shared/types.ts";
import { cardLinkMarkers, cardLinkTip } from "../src/ui/lib/card-links.ts";

const CODE = "^https://code\\.example/([^/]+)/pull/(\\d+)$";
const RULES: LinkRule[] = [
  { from: "external_ref", match: "^(.+)$", url: "https://tracker.example/{1}" },
  { from: "metadata.refs", match: CODE, url: "{0}", label: "{1}#{2}", card: { icon: "pull-request", name: "Ref" } },
  { from: "metadata.refs", match: "^https://other\\.example/m/(\\d+)$", url: "{0}", label: "!{1}", card: {} },
  { from: "metadata.docs", match: "^(https://docs\\.example/\\S+)$", url: "{1}", label: "Doc", card: {} },
  { from: "metadata.quiet", match: "^(https://\\S+)$", url: "{1}" },
];
const A = "https://code.example/app/pull/1";
const B = "https://code.example/app/pull/2";
const C = "https://other.example/m/9";

const bead = (metadata: Record<string, unknown>) => ({ id: "proj-1", external_ref: "ABC-1", metadata });

describe("cardLinkMarkers", () => {
  test("rules sharing a source make one marker; the first rule's card sets its look", () => {
    const [refs, ...rest] = cardLinkMarkers(bead({ refs: [A, C, B] }), RULES);
    expect(rest).toEqual([]);
    expect(refs).toMatchObject({ from: "metadata.refs", icon: "pull-request", name: "Ref" });
    expect(refs?.links.map((l) => l.label)).toEqual(["app#1", "app#2", "!9"]);
  });

  test("one marker per source, in rule order", () => {
    const markers = cardLinkMarkers(bead({ docs: "https://docs.example/x", refs: A }), RULES);
    expect(markers.map((m) => [m.from, m.icon, m.name, m.links.length])).toEqual([
      ["metadata.refs", "pull-request", "Ref", 1],
      ["metadata.docs", "link", null, 1],
    ]);
  });

  test("no marker without a card rule, a match, the key or metadata", () => {
    expect(cardLinkMarkers(bead({ quiet: ["https://x.example"] }), RULES)).toEqual([]);
    expect(cardLinkMarkers(bead({ refs: ["https://elsewhere.example/1"] }), RULES)).toEqual([]);
    expect(cardLinkMarkers(bead({ other: [A] }), RULES)).toEqual([]);
    expect(cardLinkMarkers({ id: "proj-1", external_ref: null }, RULES)).toEqual([]);
    expect(
      cardLinkMarkers(
        bead({ refs: [A] }),
        RULES.filter((r) => !r.card),
      ),
    ).toEqual([]);
  });

  test("tooltip: the one link's label, or a count", () => {
    const [one] = cardLinkMarkers(bead({ refs: [A] }), RULES);
    const [two] = cardLinkMarkers(bead({ refs: [A, B] }), RULES);
    const [doc] = cardLinkMarkers(bead({ docs: ["https://docs.example/a", "https://docs.example/b"] }), RULES);
    expect(one && cardLinkTip(one)).toBe("Open Ref app#1");
    expect(two && cardLinkTip(two)).toBe("2 Refs");
    expect(doc && cardLinkTip(doc)).toBe("2 links");
  });
});
