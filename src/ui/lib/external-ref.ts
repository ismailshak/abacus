/**
 * The marker on a card whose bead is tied to an outside system.
 *
 * The app decides whether: a bead has the marker exactly when its external_ref
 * is non-empty. The config's link rules only decide how it reads: the first
 * rule on `external_ref` that matches sets the label and the URL. Rules on the
 * bead id never apply here, so an id prefix does not make a bead "external".
 */
import type { Bead, LinkRule } from "../../shared/types.ts";
import { matchRule } from "./links.ts";

/** What the card shows when no rule matches the reference. */
export const EXTERNAL_REF_FALLBACK_LABEL = "external";

export interface ExternalRefMarker {
  /** The text next to the icon. */
  label: string;
  /** Where a click goes; absent when no rule matched, so nothing is clickable. */
  url?: string;
  /** The bead's external_ref as stored, for the tooltip. */
  raw: string;
}

/** The marker for a bead, or null when its external_ref is empty. */
export function externalRefMarker(
  bead: Pick<Bead, "id" | "external_ref">,
  rules: readonly LinkRule[],
): ExternalRefMarker | null {
  const raw = bead.external_ref?.trim() ?? "";
  if (raw === "") return null;
  for (const rule of rules) {
    if (rule.from !== "external_ref") continue;
    const link = matchRule(bead, rule);
    if (link) return { label: link.label || EXTERNAL_REF_FALLBACK_LABEL, url: link.url, raw };
  }
  return { label: EXTERNAL_REF_FALLBACK_LABEL, raw };
}
