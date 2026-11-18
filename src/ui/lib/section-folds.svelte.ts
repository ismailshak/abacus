/**
 * Which sections of the bead modal are folded, by their data-section name ("design", "comments").
 * Shared so the section index can show a fold and undo it. It lasts for one opening of the modal:
 * it carries over as j/k move between beads, and BeadModal clears it on close. Not persisted.
 */
export const sectionFolds = $state<Record<string, boolean>>({});

export const isFolded = (section: string): boolean => sectionFolds[section] === true;

export function toggleFold(section: string): void {
  sectionFolds[section] = !isFolded(section);
}

export function unfold(section: string): void {
  if (isFolded(section)) sectionFolds[section] = false;
}

export function clearFolds(): void {
  for (const k of Object.keys(sectionFolds)) delete sectionFolds[k];
}
