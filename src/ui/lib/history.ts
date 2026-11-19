/** The modal's Back stack: pure helpers, kept apart from the reactive state in ui.svelte.ts so they can be tested. */

/** The stack after following a link from `current` to `next`: `current` goes on top, unless there is no current bead or the link points at it. */
export function pushed(stack: readonly string[], current: string | null, next: string): string[] {
  return current === null || current === next ? [...stack] : [...stack, current];
}

/** Steps back: the newest bead in the stack that `exists` (deleted ones are dropped), and what is left below it. Null when none is left. */
export function popped(
  stack: readonly string[],
  exists: (id: string) => boolean,
): { id: string; rest: string[] } | null {
  for (let i = stack.length - 1; i >= 0; i--) {
    const id = stack[i];
    if (id !== undefined && exists(id)) return { id, rest: stack.slice(0, i) };
  }
  return null;
}

/** The part of the UI state the stack works on. */
export interface Nav {
  openId: string | null;
  history: string[];
}

/** Follow a link: the bead shown goes on the stack, then `id` is shown. */
export function follow(nav: Nav, id: string): void {
  nav.history = pushed(nav.history, nav.openId, id);
  nav.openId = id;
}

/** Back to the newest bead on the stack that `exists`. False (and the stack emptied of dead entries) when there is none. */
export function back(nav: Nav, exists: (id: string) => boolean): boolean {
  const b = popped(nav.history, exists);
  nav.history = b?.rest ?? [];
  if (b === null) return false;
  nav.openId = b.id;
  return true;
}
