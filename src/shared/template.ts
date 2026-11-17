/**
 * Regex matching and `{placeholder}` templates, shared by the server (hooks,
 * config validation) and the UI (link rules). Nothing here knows about any
 * particular tracker.
 *
 * A template mixes named placeholders (the caller says which exist, e.g.
 * {id}) with regex capture groups {0}..{9}, optionally {1:upper} or {1:lower}.
 */
import type { Bead } from "./types.ts";

/** Which bead field a rule's regex is tested against. */
export type MatchField = "id" | "external_ref";

const compiled = new Map<string, RegExp | null>();

function regexFor(source: string): RegExp | null {
  let re = compiled.get(source);
  if (re === undefined) {
    try {
      re = new RegExp(source);
    } catch {
      re = null;
    }
    compiled.set(source, re);
  }
  return re;
}

/** Whether `source` compiles as a regular expression; the error message when it does not. */
export function regexError(source: string): string | null {
  try {
    new RegExp(source);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Test one field of a bead against a regex. Returns the match (index 0 is the
 * whole match, absent groups are undefined), or null when the field is empty,
 * the regex is invalid or nothing matches.
 */
export function matchBead(
  bead: Pick<Bead, "id" | "external_ref">,
  from: MatchField,
  match: string,
): (string | undefined)[] | null {
  const source = from === "id" ? bead.id : bead.external_ref;
  if (!source) return null;
  const m = regexFor(match)?.exec(source);
  return m ? [...m] : null;
}

const PLACEHOLDER = /\{([^{}]*)\}/g;
const GROUP = /^(\d)(?::(upper|lower))?$/;

/**
 * Fill a template. `named` supplies the named placeholders; a name it lacks is
 * left as written. Regex groups that did not match become "".
 */
export function fillTemplate(
  template: string,
  groups: readonly (string | undefined)[],
  named: Readonly<Record<string, string>> = {},
): string {
  return template.replace(PLACEHOLDER, (whole, name: string) => {
    if (Object.hasOwn(named, name)) return named[name] ?? "";
    const m = GROUP.exec(name);
    if (!m) return whole;
    const g = groups[Number(m[1])] ?? "";
    return m[2] === "upper" ? g.toUpperCase() : m[2] === "lower" ? g.toLowerCase() : g;
  });
}

/** Placeholder names in `text` that are neither in `names` nor a regex group, e.g. ["lable"]. */
export function unknownPlaceholders(text: string, names: readonly string[]): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) {
    const name = m[1] ?? "";
    if (!names.includes(name) && !GROUP.test(name) && !bad.includes(name)) bad.push(name);
  }
  return bad;
}

/** Whether `text` uses a regex group placeholder ({0}..{9}). */
export function usesGroups(text: string): boolean {
  return [...text.matchAll(PLACEHOLDER)].some((m) => GROUP.test(m[1] ?? ""));
}

/** Expand a leading `~` (alone or before `/`) to `home`. */
export function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  if (path.startsWith("~/")) return `${home}${path.slice(1)}`;
  return path;
}
