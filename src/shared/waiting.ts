/**
 * The waiting-label convention: a bead blocked on someone outside the team carries one label per person, the
 * configured prefix plus a name, e.g. `waiting:sam` (a bead can carry several). The prefix is
 * `attention.waitingPrefix`; "" turns the convention off, so no label counts. Shared by the server (which reads
 * when each label was added) and the UI (chips on the board, the drawer's Waiting on column). Pure.
 */

/** Whether `label` is a waiting label under `prefix`. Always false when the prefix is "". */
export function isWaitingLabel(label: string, prefix: string): boolean {
  return prefix !== "" && label.startsWith(prefix);
}

/** The prefix in effect: "" while the feature is switched off (`attention.showWaiting`) or has no prefix. */
export function waitingPrefixIn(attention: { waitingPrefix: string; showWaiting: boolean }): string {
  return attention.showWaiting ? attention.waitingPrefix : "";
}

export interface WaitingPerson {
  /** The raw label, "waiting:sam". */
  label: string;
  /** Display name from the label, capitalised: "Sam". */
  name: string;
}

/** "sam" -> "Sam", "ann-marie" -> "Ann Marie". */
export function waitingName(slug: string): string {
  return slug
    .split(/[-_.\s]+/)
    .filter((w) => w !== "")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** The people a bead waits on, sorted by name; a label that is only the prefix is ignored. Labels with the same name count once. */
export function waitingPeople(labels: readonly string[], prefix: string): WaitingPerson[] {
  const seen = new Set<string>();
  const out: WaitingPerson[] = [];
  for (const label of labels) {
    if (!isWaitingLabel(label, prefix)) continue;
    const name = waitingName(label.slice(prefix.length));
    if (name === "" || seen.has(name)) continue;
    seen.add(name);
    out.push({ label, name });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.label.localeCompare(b.label));
}

/** The chip text for a waiting label ("waiting on Sam"), or null for any other label. */
export function waitingChipText(label: string, prefix: string): string | null {
  const person = waitingPeople([label], prefix)[0];
  return person ? `waiting on ${person.name}` : null;
}
