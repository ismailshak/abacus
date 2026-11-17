/**
 * Small per-browser preferences in localStorage. Every access is wrapped: storage can be missing,
 * blocked, full or throw on access (private windows, sandboxed frames), and the board must work
 * regardless, so a failed read is "no value" and a failed write is dropped.
 */

/** The browser's localStorage, or null when it is unavailable (touching it can throw). */
function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The JSON value stored under `key`, or undefined when there is none or it cannot be read or parsed. */
export function readPref(key: string, storage: Pick<Storage, "getItem"> | null = browserStorage()): unknown {
  try {
    const raw = storage?.getItem(key);
    return raw === null || raw === undefined ? undefined : (JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

/** Store `value` as JSON under `key`. Returns whether it was saved. */
export function writePref(
  key: string,
  value: unknown,
  storage: Pick<Storage, "setItem"> | null = browserStorage(),
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
