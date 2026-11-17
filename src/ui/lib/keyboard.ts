/**
 * The one place key presses become commands. Components register handlers
 * for commands named in keys.ts; Shell installs `handleKeydown` on window.
 *
 * A handler gets the event and returns false when it did not act (the key
 * then keeps its default behaviour). Later registrations of the same command
 * win, and unregistering restores the earlier one, so the bead modal can take
 * over a board command while it is open.
 */
import { BINDINGS, KeySequencer, normalizeKey, type KeyScope } from "./keys.ts";

export type CommandHandler = (e: KeyboardEvent, seq: string) => boolean | void;

const handlers = new Map<string, CommandHandler[]>();
const sequencer = new KeySequencer(BINDINGS);

/** Register handlers by command name. Returns a function that removes them. */
export function registerCommands(map: Record<string, CommandHandler>): () => void {
  for (const [command, fn] of Object.entries(map)) {
    const list = handlers.get(command) ?? [];
    list.push(fn);
    handlers.set(command, list);
  }
  return () => {
    for (const [command, fn] of Object.entries(map)) {
      const list = handlers.get(command);
      const i = list?.lastIndexOf(fn) ?? -1;
      if (list && i >= 0) list.splice(i, 1);
    }
  };
}

/** A field the user types into: where keys must not trigger board commands. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement)
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(t.type);
  return false;
}

/**
 * Enter and Space keep their native meaning on real controls (buttons, links, summary). Cards and
 * group headers are not controls, and neither is the fold chevron: it is a mouse affordance (z a folds
 * from the keyboard), so it must not swallow board keys when a click leaves it focused.
 */
function isNativeControl(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement &&
    !t.dataset["id"] &&
    !t.closest("[data-fold]") &&
    t.closest("button, a[href], summary, [role=menuitem]") !== null
  );
}

export function createKeyHandler(scope: () => KeyScope): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    if (isTypingTarget(e.target)) {
      sequencer.reset();
      return;
    }
    const key = normalizeKey(e);
    if (key === null) return;
    if ((key === "Enter" || key === "Space") && isNativeControl(e.target)) return;
    const r = sequencer.feed(key, scope(), e.timeStamp);
    if (r.kind === "pending") {
      e.preventDefault();
      return;
    }
    if (r.kind !== "command") return;
    const fn = handlers.get(r.command)?.at(-1);
    if (fn && fn(e, r.seq) !== false) e.preventDefault();
  };
}
