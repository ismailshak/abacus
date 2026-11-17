/**
 * External links from the config's `links` rules. Each rule tests one field
 * (the bead id or external_ref) against a regex and fills URL and label
 * templates from the capture groups: {0}..{9}, optionally {1:upper} or
 * {1:lower}. Nothing here knows about any particular tracker.
 *
 * Shared by the board (gx) and the detail modal.
 */
import { fillTemplate, matchBead } from "../../shared/template.ts";
import type { Bead, LinkRule } from "../../shared/types.ts";

export interface ResolvedLink {
  url: string;
  label: string;
  /** The rule that produced it. */
  rule: LinkRule;
  /** The rule's regex match (index 0 is the whole match). */
  groups: readonly (string | undefined)[];
}

/** The link one rule produces for a bead, or null when the rule does not match. Invalid regexes never match. */
export function matchRule(bead: Pick<Bead, "id" | "external_ref">, rule: LinkRule): ResolvedLink | null {
  const m = matchBead(bead, rule.from, rule.match);
  if (!m) return null;
  const url = fillTemplate(rule.url, m);
  if (!url) return null;
  return { url, label: fillTemplate(rule.label ?? "{0}", m), rule, groups: m };
}

/** Every link the rules produce for a bead, in rule order, without duplicate URLs. Invalid regexes are skipped. */
export function linksFor(bead: Pick<Bead, "id" | "external_ref">, rules: readonly LinkRule[]): ResolvedLink[] {
  const out: ResolvedLink[] = [];
  for (const rule of rules) {
    const link = matchRule(bead, rule);
    if (link && !out.some((l) => l.url === link.url)) out.push(link);
  }
  return out;
}

/** The first link for a bead (what gx opens), or null. */
export function linkFor(bead: Pick<Bead, "id" | "external_ref">, rules: readonly LinkRule[]): ResolvedLink | null {
  return linksFor(bead, rules)[0] ?? null;
}
