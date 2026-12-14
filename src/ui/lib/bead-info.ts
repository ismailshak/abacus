/**
 * Display helpers about a bead and its neighbours, shared by the card and the
 * detail modal. Pure.
 */
import { bucketsOf } from "../../shared/graph.ts";
import { DEFAULT_CLOSE_REASON } from "../../shared/mutations.ts";
import type { Bead, Config } from "../../shared/types.ts";
export { nearestEpic as epicOf } from "./ancestry.ts";

/** An epic title without a leading tracker key such as "[PROJ-123] ". */
export function shortTitle(title: string): string {
  return title.replace(/^\[[A-Za-z]+-\d+\]\s*/, "");
}

/**
 * What an epic's tag colour is hashed from, per `epics.colorFrom`: its id, or its title without a tracker key
 * (so renaming the key keeps the colour).
 */
export function epicColorKey(epic: { id: string; title: string }, colorFrom: "title" | "id"): string {
  return colorFrom === "id" ? epic.id : shortTitle(epic.title);
}

/** Why a bead was closed, or null for an open bead, a blank reason or the placeholder used when none was given. */
export function closeReason(bead: Pick<Bead, "status" | "close_reason">): string | null {
  const reason = bead.close_reason?.trim();
  if (bead.status !== "closed" || !reason || reason === DEFAULT_CLOSE_REASON) return null;
  return reason;
}

/** The first whitespace-separated token of a person's name ("Jo Doe" -> "Jo"). */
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

export function bucketTag(b: Pick<Bead, "id" | "labels">, config: Pick<Config, "buckets">): BucketTag | null {
  const labels = bucketsOf(b, config.buckets);
  const first = labels[0];
  if (first === undefined) return null;
  const all = labels.map((l) => bucketName(l, config));
  return { name: all[0] ?? first, extra: labels.length - 1, all };
}
