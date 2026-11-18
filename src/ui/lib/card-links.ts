/**
 * Link markers at the end of a card's title, one per metadata source a link rule opts in with
 * `card` (e.g. every rule on `metadata.prs`). Unlike the external-ref marker, which the app shows
 * whenever external_ref is set, these exist only through config: a source without a `card` rule,
 * or whose values no rule matches, shows nothing.
 */
import { isMetadataField, type Matchable } from "../../shared/template.ts";
import type { LinkIcon, LinkRule } from "../../shared/types.ts";
import { matchRuleAll, type ResolvedLink } from "./links.ts";

export interface CardLinkMarker {
  /** The rules' `from`, e.g. "metadata.prs". */
  from: string;
  icon: LinkIcon;
  /** What one link is called in the tooltip ("PR"), or null to say "link". */
  name: string | null;
  /** In rule order, then value order, without duplicate URLs. Never empty. */
  links: ResolvedLink[];
}

/** The markers for a bead, in the order their sources first appear in the rules. */
export function cardLinkMarkers(bead: Matchable, rules: readonly LinkRule[]): CardLinkMarker[] {
  const bySource = new Map<string, CardLinkMarker>();
  for (const rule of rules) {
    if (!rule.card || !isMetadataField(rule.from)) continue;
    let marker = bySource.get(rule.from);
    if (!marker) {
      marker = {
        from: rule.from,
        icon: rule.card.icon ?? "link",
        name: rule.card.name ?? null,
        links: [],
      };
      bySource.set(rule.from, marker);
    }
    for (const link of matchRuleAll(bead, rule)) {
      if (!marker.links.some((l) => l.url === link.url)) marker.links.push(link);
    }
  }
  return [...bySource.values()].filter((m) => m.links.length > 0);
}

/** The marker's tooltip: "Open PR repo#12" for one link, "2 PRs" for several ("Open repo#12", "2 links" without a name). */
export function cardLinkTip(marker: CardLinkMarker): string {
  const [first] = marker.links;
  if (marker.links.length === 1 && first)
    return marker.name ? `Open ${marker.name} ${first.label}` : `Open ${first.label}`;
  return `${marker.links.length} ${marker.name ? `${marker.name}s` : "links"}`;
}
