/**
 * The order of the tags in a card's meta row, after the always-first priority: blocked marker, subtask fold,
 * bucket, epic, waiting-on chip, other assignee, due date. Pure; Card.svelte renders one block per kind.
 */

export const META_ORDER = ["blocked", "fold", "bucket", "epic", "waiting", "who", "due"] as const;
export type MetaTag = (typeof META_ORDER)[number];

/** The tags to show, in display order: those present, each once. */
export function metaTags(present: Readonly<Record<MetaTag, boolean>>): MetaTag[] {
  return META_ORDER.filter((k) => present[k]);
}
