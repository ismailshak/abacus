/**
 * Reminders to update a linked external item, shown until dismissed. Kept in
 * memory and mirrored to localStorage (every access wrapped in try/catch, so a
 * blocked store only means they do not survive a reload).
 */
import type { Bead, Lane, LinkRule } from "../../shared/types.ts";
import { addReminder, parseReminders, reminderFor, removeReminder, type Reminder } from "./reminders.ts";

const KEY = "abacus.reminders";

function load(): Reminder[] {
  try {
    return parseReminders(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function save(list: readonly Reminder[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage unavailable: reminders stay in memory only.
  }
}

export const reminders = $state<{ list: Reminder[] }>({ list: load() });

/** A bead moved into `lane` (confirmed by the server): remind if a link rule asks for it. */
export function remindLaneChange(
  bead: Pick<Bead, "id" | "external_ref">,
  lane: Lane,
  rules: readonly LinkRule[],
): void {
  const r = reminderFor(bead, lane, rules);
  if (!r) return;
  reminders.list = addReminder(reminders.list, r);
  save(reminders.list);
}

export function dismissReminder(beadId: string): void {
  reminders.list = removeReminder(reminders.list, beadId);
  save(reminders.list);
}
