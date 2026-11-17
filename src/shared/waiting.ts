/**
 * The `waiting:<name>` label convention: a bead blocked on someone outside the team carries one label per
 * person (see beads-conventions.md in the knowledge base). Shared by the server (which reads when each label
 * was added) and the UI (chips on the board, the drawer's Waiting on column). Pure.
 */

export const WAITING_PREFIX = "waiting:";

export interface WaitingPerson {
  /** The raw label, "waiting:ryan". */
  label: string;
  /** Display name from the label, capitalised: "Ryan". */
  name: string;
}

/** "ryan" -> "Ryan", "ann-marie" -> "Ann Marie". */
export function waitingName(slug: string): string {
  return slug
    .split(/[-_.\s]+/)
    .filter((w) => w !== "")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** The people a bead waits on, sorted by name; an empty `waiting:` is ignored. Labels with the same name count once. */
export function waitingPeople(labels: readonly string[]): WaitingPerson[] {
  const seen = new Set<string>();
  const out: WaitingPerson[] = [];
  for (const label of labels) {
    if (!label.startsWith(WAITING_PREFIX)) continue;
    const name = waitingName(label.slice(WAITING_PREFIX.length));
    if (name === "" || seen.has(name)) continue;
    seen.add(name);
    out.push({ label, name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.label.localeCompare(b.label));
}

/** The chip text for a waiting label ("waiting on Ryan"), or null for any other label. */
export function waitingChipText(label: string): string | null {
  const person = waitingPeople([label])[0];
  return person ? `waiting on ${person.name}` : null;
}
