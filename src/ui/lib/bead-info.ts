/**
 * Display helpers about a bead and its neighbours, shared by the card and the
 * detail modal. Pure.
 */
import { bucketLabels } from "../../shared/graph.ts";
import type { Bead, Config } from "../../shared/types.ts";

/** The nearest epic up the parent chain, or null. Guards against cycles. */
export function epicOf(b: Bead, byId: ReadonlyMap<string, Bead>): Bead | null {
  const seen = new Set([b.id]);
  for (let p = b.parent; p !== null && !seen.has(p);) {
    seen.add(p);
    const x = byId.get(p);
    if (!x) return null;
    if (x.issue_type === "epic") return x;
    p = x.parent;
  }
  return null;
}

/** An epic title without a leading tracker key such as "[SRENG-123] ". */
export function shortTitle(title: string): string {
  return title.replace(/^\[[A-Za-z]+-\d+\]\s*/, "");
}

/** The first whitespace-separated token of a person's name ("Ankit Rao" -> "Ankit"). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** A bucket label's friendly name from config, or the raw label. */
export function bucketName(label: string, config: Pick<Config, "buckets">): string {
  return config.buckets.names[label] ?? label;
}

export interface BucketTag {
  /** Friendly name of the first bucket. */
  name: string;
  /** How many more buckets there are (shown as +N). */
  extra: number;
  /** Every bucket's friendly name, for the tooltip. */
  all: string[];
}

export function bucketTag(b: Pick<Bead, "labels">, config: Pick<Config, "buckets">): BucketTag | null {
  const labels = bucketLabels(b, config.buckets.prefix);
  const first = labels[0];
  if (first === undefined) return null;
  const all = labels.map((l) => bucketName(l, config));
  return { name: all[0] ?? first, extra: labels.length - 1, all };
}
