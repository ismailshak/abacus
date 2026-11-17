/**
 * Reminder text templates for link rules (`links[].reminders`). Shared by the
 * server (config validation) and the UI (filling the text).
 *
 * Placeholders: {label} and {key} (the external item's label), {status} (the
 * external status name), {lane} (the lane's display name), {id} (the bead id),
 * and {0}..{9} (regex capture groups of the rule, optionally {1:upper} or
 * {1:lower}). Nothing here knows about any particular tracker.
 */

export const NAMED_PLACEHOLDERS = ["label", "key", "status", "lane", "id"] as const;

/** Text used when a reminder configures only a status. */
export const DEFAULT_REMINDER_TEXT = "Move {label} to {status} in the tracker.";

const PLACEHOLDER = /\{([^{}]*)\}/g;
const KNOWN = new RegExp(`^(?:${NAMED_PLACEHOLDERS.join("|")}|\\d(?::(?:upper|lower))?)$`);

/** Placeholder names in `text` that are not supported, e.g. ["lable"]. */
export function unknownPlaceholders(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1] ?? "";
    if (!KNOWN.test(name) && !bad.includes(name)) bad.push(name);
  }
  return bad;
}

export interface ReminderValues {
  label: string;
  status: string;
  lane: string;
  id: string;
  /** The rule's regex match (index 0 is the whole match). */
  groups: readonly (string | undefined)[];
}

/** Fill a reminder template. Unknown or unmatched placeholders become "". */
export function fillReminderText(template: string, v: ReminderValues): string {
  return template.replace(/\{([^{}]*)\}/g, (_, name: string) => {
    switch (name) {
      case "label":
      case "key":
        return v.label;
      case "status":
        return v.status;
      case "lane":
        return v.lane;
      case "id":
        return v.id;
    }
    const m = /^(\d)(?::(upper|lower))?$/.exec(name);
    if (!m) return "";
    const g = v.groups[Number(m[1])] ?? "";
    return m[2] === "upper" ? g.toUpperCase() : m[2] === "lower" ? g.toLowerCase() : g;
  });
}
