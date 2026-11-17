/**
 * Pure logic for lane-change reminders: which reminder (if any) a bead's move
 * calls for, and the list rules (one per bead, newest replaces). The app never
 * writes to the external tracker; it only reminds. State lives in
 * reminders.svelte.ts.
 */
import { DEFAULT_REMINDER_TEXT, fillReminderText } from "../../shared/reminders.ts";
import type { Bead, Lane, LinkRule } from "../../shared/types.ts";
import { matchRule } from "./links.ts";

export interface Reminder {
  /** The bead that moved; also the de-dupe key. */
  beadId: string;
  /** Key and display name of the lane it moved into. */
  laneKey: string;
  laneName: string;
  /** Label and URL of the external item. */
  label: string;
  url: string;
  /** The external status it should move to. */
  status: string;
  /** The filled message. */
  text: string;
}

/**
 * The reminder for a bead that moved into `lane`, from the first link rule that
 * matches the bead and configures that lane; null when none does.
 */
export function reminderFor(
  bead: Pick<Bead, "id" | "external_ref">,
  lane: Pick<Lane, "key" | "name">,
  rules: readonly LinkRule[],
): Reminder | null {
  for (const rule of rules) {
    const conf = rule.reminders?.[lane.key];
    if (!conf) continue;
    const link = matchRule(bead, rule);
    if (!link) continue;
    const values = { label: link.label, status: conf.status, lane: lane.name, id: bead.id, groups: link.groups };
    return {
      beadId: bead.id,
      laneKey: lane.key,
      laneName: lane.name,
      label: link.label,
      url: link.url,
      status: conf.status,
      text: fillReminderText(conf.text ?? DEFAULT_REMINDER_TEXT, values),
    };
  }
  return null;
}

/** Add a reminder; one per bead, so a newer one replaces the old and goes last. */
export function addReminder(list: readonly Reminder[], r: Reminder): Reminder[] {
  return [...list.filter((x) => x.beadId !== r.beadId), r];
}

export function removeReminder(list: readonly Reminder[], beadId: string): Reminder[] {
  return list.filter((x) => x.beadId !== beadId);
}

/** Read a stored list defensively: anything malformed is dropped. */
export function parseReminders(raw: string | null): Reminder[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  let out: Reminder[] = [];
  for (const x of data as Record<string, unknown>[]) {
    const fields = ["beadId", "laneKey", "laneName", "label", "url", "status", "text"] as const;
    if (typeof x !== "object" || x === null || fields.some((f) => typeof x[f] !== "string")) continue;
    out = addReminder(out, x as unknown as Reminder);
  }
  return out;
}
