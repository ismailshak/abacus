/**
 * External links from the config's `links` rules. Each rule tests one field (the bead id,
 * external_ref, or a `metadata.<key>`) against a regex and fills URL and label templates from the
 * capture groups: {0}..{9}, optionally {1:upper} or {1:lower}. A metadata array is tested element
 * by element, so one rule can give several links. Nothing here knows about any particular tracker.
 *
 * Shared by the board (gx, card markers) and the detail modal.
 */
import { fillTemplate, matchBeadAll, type Matchable } from "../../shared/template.ts";
import type { LinkRule } from "../../shared/types.ts";

export interface ResolvedLink {
  url: string;
  label: string;
  /** The rule that produced it. */
  rule: LinkRule;
  /** The rule's regex match (index 0 is the whole match). */
  groups: readonly (string | undefined)[];
}

/** Every link one rule produces for a bead, one per matching value. Invalid regexes never match. */
export function matchRuleAll(bead: Matchable, rule: LinkRule): ResolvedLink[] {
  const out: ResolvedLink[] = [];
  for (const m of matchBeadAll(bead, rule.from, rule.match)) {
    const url = fillTemplate(rule.url, m);
    if (url) out.push({ url, label: fillTemplate(rule.label ?? "{0}", m), rule, groups: m });
  }
  return out;
}

/** The first link one rule produces for a bead, or null when the rule does not match. */
export function matchRule(bead: Matchable, rule: LinkRule): ResolvedLink | null {
  return matchRuleAll(bead, rule)[0] ?? null;
}

/** Every link the rules produce for a bead, in rule order, without duplicate URLs. Invalid regexes are skipped. */
export function linksFor(bead: Matchable, rules: readonly LinkRule[]): ResolvedLink[] {
  const out: ResolvedLink[] = [];
  for (const rule of rules) {
    for (const link of matchRuleAll(bead, rule)) if (!out.some((l) => l.url === link.url)) out.push(link);
  }
  return out;
}

/** The first link for a bead (what gx opens), or null. */
export function linkFor(bead: Matchable, rules: readonly LinkRule[]): ResolvedLink | null {
  return linksFor(bead, rules)[0] ?? null;
}
