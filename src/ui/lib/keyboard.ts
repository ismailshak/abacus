/**
 * The one place key presses become commands. Components register handlers
 * for commands named in keys.ts; Shell installs `keydownListener(createKeyHandler(...))` on window.
 * Routing works on plain data (KeyPress, TargetInfo); keyPress and describeTarget adapt real DOM events.
 *
 * A handler gets the event and returns false when it did not act (the key
 * then keeps its default behaviour). Later registrations of the same command
 * win, and unregistering restores the earlier one, so the bead modal can take
 * over a board command while it is open.
 *
 * A registration may say `when` it applies: a handler whose `when` is false is
 * passed over, so two panes can share a command and the active one gets it
 * (the Big Picture's tree and drawer both walk their rows with j/k in the bead
 * modal, routed by bigPicture.pane).
 *
 * The context menu (context-menu.ts) runs the same handlers through `runCommand`, with no event and
 * the sequence the keys would have produced ("d d", "m 3", "2"), so a menu item does exactly what
 * its key does.
 */
import { BINDINGS, KeySequencer, normalizeKey, type KeyLike, type KeyScope } from "./keys.ts";

/** `e` is null when the command comes from a menu rather than a key press. */
export type CommandHandler = (e: KeyboardEvent | null, seq: string) => boolean | void;

export interface RegisterOptions {
  /** The handlers apply only while this is true; otherwise an earlier registration gets the command. */
  when?: () => boolean;
}

interface Entry {
  fn: CommandHandler;
  when: (() => boolean) | undefined;
}

const handlers = new Map<string, Entry[]>();
const sequencer = new KeySequencer(BINDINGS);
/** The scope getter of the installed key handler, so menus can ask which scope is active. */
let scopeOf: (() => KeyScope) | null = null;

/** Register handlers by command name. Returns a function that removes them. */
export function registerCommands(map: Record<string, CommandHandler>, opts: RegisterOptions = {}): () => void {
  const added: [string, Entry][] = Object.entries(map).map(([command, fn]) => [command, { fn, when: opts.when }]);
  for (const [command, entry] of added) {
    const list = handlers.get(command) ?? [];
    list.push(entry);
    handlers.set(command, list);
  }
  return () => {
    for (const [command, entry] of added) {
      const list = handlers.get(command);
      const i = list?.lastIndexOf(entry) ?? -1;
      if (list && i >= 0) list.splice(i, 1);
    }
  };
}

/** The handler a command runs: the latest registration that applies now. */
export function handlerFor(command: string): CommandHandler | undefined {
  const list = handlers.get(command) ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i];
    if (entry && (entry.when === undefined || entry.when())) return entry.fn;
  }
  return undefined;
}

/**
 * An element as key routing sees it: the few facts the decisions below read, so they need no DOM.
 * `describeTarget` builds these from a real event target.
 */
export interface ElementInfo {
  /** The tag name, lower-case. */
  tag: string;
  /** An input's type, as `input.type` reports it (lower-case; "text" when missing or unknown). */
  type?: string;
  /** The element is editable text (`isContentEditable`, which it may inherit). */
  contentEditable?: boolean;
  role?: string | null;
  /** It has an `href` attribute. */
  href?: boolean;
  /** It has a `data-fold` attribute (the fold chevron). */
  fold?: boolean;
  /** It has a non-empty `data-id` (a card or a group header). */
  id?: boolean;
}

/** An event target and its ancestors, innermost first; empty when the target is not an HTML element. */
export type TargetInfo = readonly ElementInfo[];

/** Input types that are controls rather than text fields: keys go to the board, not the field. */
const NON_TEXT_INPUTS = ["checkbox", "radio", "button", "submit", "reset", "range", "color"];

/** A field the user types into: where keys must not trigger board commands. */
export function isTypingTarget(t: TargetInfo): boolean {
  const el = t[0];
  if (!el) return false;
  if (el.contentEditable) return true;
  if (el.tag === "textarea" || el.tag === "select") return true;
  if (el.tag === "input") return !NON_TEXT_INPUTS.includes(el.type ?? "text");
  return false;
}

/** Matches `button, a[href], summary, [role=menuitem]`. */
const isControl = (el: ElementInfo): boolean =>
  el.tag === "button" || (el.tag === "a" && !!el.href) || el.tag === "summary" || el.role === "menuitem";

/**
 * Enter and Space keep their native meaning on real controls (buttons, links, summary), and inside them.
 * Cards and group headers are not controls, and neither is the fold chevron: it is a mouse affordance
 * (z a folds from the keyboard), so it must not swallow board keys when a click leaves it focused.
 */
export function isNativeControl(t: TargetInfo): boolean {
  const el = t[0];
  return !!el && !el.id && !t.some((a) => a.fold) && t.some(isControl);
}

/** The adapter from the DOM: a real event target as TargetInfo. */
export function describeTarget(t: EventTarget | null): TargetInfo {
  if (!(t instanceof HTMLElement)) return [];
  const path: ElementInfo[] = [];
  for (let el: Element | null = t; el; el = el.parentElement) {
    path.push({
      tag: el.tagName.toLowerCase(),
      ...(el instanceof HTMLInputElement ? { type: el.type } : {}),
      contentEditable: el instanceof HTMLElement && el.isContentEditable,
      role: el.getAttribute("role"),
      href: el.hasAttribute("href"),
      fold: el.hasAttribute("data-fold"),
      id: el instanceof HTMLElement && !!el.dataset["id"],
    });
  }
  return path;
}

/** The scope keys apply in right now, or null before Shell installs the key handler. */
export function currentScope(): KeyScope | null {
  return scopeOf?.() ?? null;
}

/**
 * Whether `command` with `seq` would run right now: the sequence is bound to the command in the current
 * scope (as the sequencer requires) and a handler applies. What a menu checks before offering an item.
 */
export function canRun(command: string, seq: string, bindings = BINDINGS): boolean {
  const scope = currentScope();
  if (scope === null) return false;
  return (
    bindings.some((b) => b.command === command && b.seq === seq && b.scopes.includes(scope)) && !!handlerFor(command)
  );
}

/** Run a command as if its keys were pressed. Returns whether a handler ran and acted. */
export function runCommand(command: string, seq: string): boolean {
  if (!canRun(command, seq)) return false;
  sequencer.reset();
  return handlerFor(command)?.(null, seq) !== false;
}

/** A key press as plain data: what routing reads from a keydown. */
export interface KeyPress extends KeyLike {
  defaultPrevented: boolean;
  isComposing: boolean;
  /** The event's timeStamp, for the sequencer's prefix timeout. */
  timeStamp: number;
  target: TargetInfo;
}

/**
 * Routes a key press to its command's handler. Returns whether the press was used (a handler acted, or a
 * prefix such as "g" waits for its next key), so the caller prevents its default. `event` is passed to the
 * handler as is (null when there is none).
 */
export type KeyHandler = (k: KeyPress, event?: KeyboardEvent | null) => boolean;

/** The key handler for the app. `keys` is the sequencer it feeds; tests pass one with their own bindings. */
export function createKeyHandler(scope: () => KeyScope, keys: KeySequencer = sequencer): KeyHandler {
  scopeOf = scope;
  return (k, event = null) => {
    if (k.defaultPrevented || k.isComposing) return false;
    if (isTypingTarget(k.target)) {
      keys.reset();
      return false;
    }
    const key = normalizeKey(k);
    if (key === null) return false;
    if ((key === "Enter" || key === "Space") && isNativeControl(k.target)) return false;
    const r = keys.feed(key, scope(), k.timeStamp);
    if (r.kind === "pending") return true;
    if (r.kind !== "command") return false;
    const fn = handlerFor(r.command);
    return !!fn && fn(event, r.seq) !== false;
  };
}

/** The adapter from the DOM: a real KeyboardEvent as a KeyPress. */
export function keyPress(e: KeyboardEvent): KeyPress {
  return {
    key: e.key,
    ctrlKey: e.ctrlKey,
    altKey: e.altKey,
    metaKey: e.metaKey,
    shiftKey: e.shiftKey,
    defaultPrevented: e.defaultPrevented,
    isComposing: e.isComposing,
    timeStamp: e.timeStamp,
    target: describeTarget(e.target),
  };
}

/** The keydown listener Shell installs on window: the event goes in as plain data, and a used key's default is prevented. */
export function keydownListener(handle: KeyHandler): (e: KeyboardEvent) => void {
  return (e) => {
    if (handle(keyPress(e), e)) e.preventDefault();
  };
}
