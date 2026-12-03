/**
 * Pure search and filter logic: which beads match a FilterState, the search
 * snippet a card shows, and faceted counts for the filter popovers. No DOM,
 * no Svelte. The reactive state lives in filters.svelte.ts.
 *
 * Search: whitespace-separated terms, case-insensitive, all must match (AND),
 * each anywhere across id, title and the four text fields. Filters: different
 * facets combine with AND. Inside one multi-select, included values OR and
 * excluded values always remove (AND NOT).
 */
import { bucketsOf, isBucketLabel } from "../../shared/graph.ts";
import type { Bead, Config, LinkRule, TextField } from "../../shared/types.ts";
import { epicAncestors as epicAncestorBeads } from "./ancestry.ts";
import { linkFor } from "./links.ts";

/** The "No bucket" option of the bucket filter (never a real label). */
export const NO_BUCKET = "";
/** The "Unassigned" option of the assignee filter. */
export const NO_ASSIGNEE = "";

/**
 * The values picked in one multi-select. A bead passes when `include` is empty or it has one of
 * those values, and it has none of the `exclude` values. A value is never in both.
 */
export interface Picks<T> {
  include: T[];
  exclude: T[];
}

export const noPicks = <T>(): Picks<T> => ({ include: [], exclude: [] });

/** Picks that include just these values. */
export const onlyPicks = <T>(...include: T[]): Picks<T> => ({ include, exclude: [] });

export const hasPicks = (p: Picks<unknown>): boolean => p.include.length > 0 || p.exclude.length > 0;

export type PickState = "off" | "include" | "exclude";

export function pickState<T>(p: Picks<T>, value: T): PickState {
  if (p.include.includes(value)) return "include";
  return p.exclude.includes(value) ? "exclude" : "off";
}

/**
 * How a pick changes one multi-select filter:
 * - toggle: include ↔ off; an excluded value goes off (a plain click in a filter menu)
 * - add: include it, whatever it was (a plain click on a card tag)
 * - exclude: exclude ↔ off; an included value flips to excluded (⌥-click)
 * - only: include just this value; every other include and exclude clears (⌘-click)
 */
export type PickHow = "toggle" | "add" | "exclude" | "only";

const drop = <T>(list: T[], value: T): boolean => {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1);
  return i >= 0;
};

export function pick<T>(p: Picks<T>, value: T, how: PickHow): void {
  switch (how) {
    case "toggle":
      if (!drop(p.include, value) && !drop(p.exclude, value)) p.include.push(value);
      return;
    case "add":
      drop(p.exclude, value);
      if (!p.include.includes(value)) p.include.push(value);
      return;
    case "exclude":
      if (!drop(p.exclude, value)) {
        drop(p.include, value);
        p.exclude.push(value);
      }
      return;
    case "only":
      p.include = [value];
      p.exclude = [];
      return;
  }
}

/** The pick a click or Enter asks for: ⌘ only, ⌥ exclude, else `plain`. */
export const pickFromModifiers = (
  e: Pick<MouseEvent | KeyboardEvent, "metaKey" | "altKey">,
  plain: PickHow,
): PickHow => (e.metaKey ? "only" : e.altKey ? "exclude" : plain);

export interface FilterState {
  query: string;
  /** Epic ids: their descendants. */
  epics: Picks<string>;
  /** Bucket labels, or NO_BUCKET. */
  buckets: Picks<string>;
  /** Labels that are not buckets. */
  labels: Picks<string>;
  /** Issue types (bug, feature, task, ...). */
  types: Picks<string>;
  priorities: Picks<number>;
  /** Assignee names, or NO_ASSIGNEE. */
  assignees: Picks<string>;
  /** Keep only beads with an external link. */
  linked: boolean;
}

export const emptyFilter = (): FilterState => ({
  query: "",
  epics: noPicks(),
  buckets: noPicks(),
  labels: noPicks(),
  types: noPicks(),
  priorities: noPicks(),
  assignees: noPicks(),
  linked: false,
});

export interface FilterContext {
  byId: ReadonlyMap<string, Bead>;
  buckets: Config["buckets"];
  links: readonly LinkRule[];
}

export type Facet = "query" | "epic" | "bucket" | "label" | "type" | "priority" | "assignee" | "linked";

/** Lower-cased search terms. */
export function parseTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export const hasQuery = (f: Pick<FilterState, "query">): boolean => parseTerms(f.query).length > 0;

export function isFilterActive(f: FilterState): boolean {
  return (
    hasQuery(f) ||
    hasPicks(f.epics) ||
    hasPicks(f.buckets) ||
    hasPicks(f.labels) ||
    hasPicks(f.types) ||
    hasPicks(f.priorities) ||
    hasPicks(f.assignees) ||
    f.linked
  );
}

// ── Search ──────────────────────────────────────────────────────────────────

const BODY_FIELDS: readonly { field: Exclude<TextField, "title">; label: string }[] = [
  { field: "description", label: "Description" },
  { field: "design", label: "Design" },
  { field: "acceptance_criteria", label: "Acceptance" },
  { field: "notes", label: "Notes" },
];

/** Bead objects are replaced on every change, so caching by identity is safe. */
const headCache = new WeakMap<Bead, string>();
const bodyCache = new WeakMap<Bead, string>();

function headOf(b: Bead): string {
  let s = headCache.get(b);
  if (s === undefined) headCache.set(b, (s = `${b.id}\n${b.title}`.toLowerCase()));
  return s;
}

function bodyOf(b: Bead): string {
  let s = bodyCache.get(b);
  if (s === undefined)
    bodyCache.set(
      b,
      (s = BODY_FIELDS.map((f) => b[f.field])
        .join("\n")
        .toLowerCase()),
    );
  return s;
}

/** Every term appears somewhere in the bead's id, title or text fields. Terms never contain whitespace, so the joins cannot create false hits. */
export function matchesTerms(b: Bead, terms: readonly string[]): boolean {
  if (terms.length === 0) return true;
  const head = headOf(b);
  return terms.every((t) => head.includes(t) || bodyOf(b).includes(t));
}

/** The terms that are not in the id or title. */
function bodyOnlyTerms(b: Bead, terms: readonly string[]): string[] {
  const head = headOf(b);
  return terms.filter((t) => !head.includes(t));
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A case-insensitive regex for any of the terms, longest first. */
function termsRe(terms: readonly string[]): RegExp | null {
  if (terms.length === 0) return null;
  const alts = [...new Set(terms)].sort((a, b) => b.length - a.length).map(escapeRe);
  return new RegExp(alts.join("|"), "gi");
}

export interface Segment {
  text: string;
  mark: boolean;
}

/** Split text into plain and matched segments for <mark>. */
export function highlight(text: string, terms: readonly string[]): Segment[] {
  const re = termsRe(terms);
  if (!re || text === "") return [{ text, mark: false }];
  const out: Segment[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index;
    if (i > at) out.push({ text: text.slice(at, i), mark: false });
    out.push({ text: m[0], mark: true });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: false });
  return out;
}

/** Rough markdown to plain text: drop fences, backticks, heading, quote and list markers, `*` emphasis, link brackets; collapse whitespace. */
export function plainText(md: string): string {
  return md
    .replace(/```[^\n]*\n?/g, " ")
    .replace(/`/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[[\]]/g, "")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-+*]|\d+\.)\s+/gm, "")
    .replace(/\*+|~~/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface Snippet {
  field: Exclude<TextField, "title">;
  /** Short field name for the card ("Description", "Acceptance"). */
  label: string;
  parts: Segment[];
}

const SNIPPET_LEN = 90;
const SNIPPET_LEAD = 24;

function excerpt(text: string, hit: number): string {
  let start = Math.max(0, hit - SNIPPET_LEAD);
  if (start > 0) {
    const sp = text.indexOf(" ", start);
    if (sp >= 0 && sp < hit) start = sp + 1;
  }
  let end = Math.min(text.length, start + SNIPPET_LEN);
  if (end < text.length) {
    const sp = text.lastIndexOf(" ", end);
    if (sp > hit) end = sp;
  }
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}

/**
 * The body excerpt a card shows when some search term is not in its id or
 * title: about 90 characters around the first hit of such a term, in the first
 * field that has one, with every term marked. Null when the id and title
 * already explain the match (or there is no search).
 */
export function snippetFor(b: Bead, terms: readonly string[]): Snippet | null {
  const missing = bodyOnlyTerms(b, terms);
  const re = termsRe(missing);
  if (!re) return null;
  for (const { field, label } of BODY_FIELDS) {
    const raw = b[field];
    if (!raw) continue;
    for (const text of [plainText(raw), raw.replace(/\s+/g, " ").trim()]) {
      re.lastIndex = 0;
      const m = re.exec(text);
      if (m) return { field, label, parts: highlight(excerpt(text, m.index), terms) };
    }
  }
  return null;
}

// ── Filters ─────────────────────────────────────────────────────────────────

/** Ids of every epic up the parent chain, nearest first. Guards against cycles. */
export function epicAncestors(b: Bead, byId: ReadonlyMap<string, Bead>): string[] {
  return epicAncestorBeads(b, byId).map((e) => e.id);
}

/** The epic "filter to this bead's epic" means: the bead itself when it is an epic, else its nearest epic ancestor; null when it has none. */
export function epicFor(b: Bead, byId: ReadonlyMap<string, Bead>): string | null {
  return b.issue_type === "epic" ? b.id : (epicAncestors(b, byId)[0] ?? null);
}

/** The bead's bucket filter keys: its bucket labels, or [NO_BUCKET]. */
export function bucketKeys(b: Bead, buckets: Config["buckets"]): string[] {
  const l = bucketsOf(b, buckets);
  return l.length > 0 ? l : [NO_BUCKET];
}

/** Labels that are not buckets. */
export function plainLabels(b: Bead, buckets: Config["buckets"]): string[] {
  return b.labels.filter((l) => !isBucketLabel(l, buckets));
}

/** The bead's assignee filter key: its assignee, or NO_ASSIGNEE. */
export const assigneeKey = (b: Pick<Bead, "assignee">): string => b.assignee ?? NO_ASSIGNEE;

export const isLinked = (b: Bead, links: readonly LinkRule[]): boolean => linkFor(b, links) !== null;

type Passes = Record<Facet, boolean>;

/** Does a bead with these keys pass the picks? `keys` is only called when something is picked. */
function picker<T>(p: Picks<T>): (keys: () => readonly T[]) => boolean {
  if (!hasPicks(p)) return () => true;
  const include = new Set(p.include);
  const exclude = new Set(p.exclude);
  return (keysOf) => {
    const keys = keysOf();
    return (include.size === 0 || keys.some((k) => include.has(k))) && !keys.some((k) => exclude.has(k));
  };
}

/** A matcher with the terms parsed and the value sets built once. */
export function compileFilter(f: FilterState, ctx: FilterContext): (b: Bead) => Passes {
  const terms = parseTerms(f.query);
  const epic = picker(f.epics);
  const bucket = picker(f.buckets);
  const label = picker(f.labels);
  const type = picker(f.types);
  const priority = picker(f.priorities);
  const assignee = picker(f.assignees);
  return (b) => ({
    query: matchesTerms(b, terms),
    epic: epic(() => epicAncestors(b, ctx.byId)),
    bucket: bucket(() => bucketKeys(b, ctx.buckets)),
    label: label(() => b.labels),
    type: type(() => [b.issue_type]),
    priority: priority(() => [b.priority]),
    assignee: assignee(() => [assigneeKey(b)]),
    linked: !f.linked || isLinked(b, ctx.links),
  });
}

const allPass = (p: Passes, except?: Facet): boolean => (Object.keys(p) as Facet[]).every((k) => k === except || p[k]);

/** A predicate for the board: does the bead pass every filter? */
export function beadMatcher(f: FilterState, ctx: FilterContext): (b: Bead) => boolean {
  const passes = compileFilter(f, ctx);
  return (b) => allPass(passes(b));
}

/** Does one bead pass every filter (or every filter but `except`)? */
export function matchBead(b: Bead, f: FilterState, ctx: FilterContext, except?: Facet): boolean {
  return allPass(compileFilter(f, ctx)(b), except);
}

export interface FacetCounts {
  /**
   * Per option key: beads that would match with that option included, given the other filters and
   * the facet's other excludes. Every option seen in the population has a key, possibly 0.
   */
  epics: Map<string, number>;
  buckets: Map<string, number>;
  labels: Map<string, number>;
  types: Map<string, number>;
  priorities: Map<number, number>;
  assignees: Map<string, number>;
  linked: number;
}

/**
 * Faceted counts over `population` (the beads the board could show): each
 * facet's options are counted against every other active filter, so a count
 * says what choosing that option would leave.
 */
export function facetCounts(population: Iterable<Bead>, f: FilterState, ctx: FilterContext): FacetCounts {
  const passes = compileFilter(f, ctx);
  const out: FacetCounts = {
    epics: new Map(),
    buckets: new Map(),
    labels: new Map(),
    types: new Map(),
    priorities: new Map(),
    assignees: new Map(),
    linked: 0,
  };
  const excluded = {
    epics: new Set(f.epics.exclude),
    buckets: new Set(f.buckets.exclude),
    labels: new Set(f.labels.exclude),
    types: new Set(f.types.exclude),
    priorities: new Set(f.priorities.exclude),
    assignees: new Set(f.assignees.exclude),
  };
  /** Count each key when the bead passes the other facets and no other key of it is excluded. */
  const bump = <K>(map: Map<K, number>, keys: readonly K[], others: boolean, exclude: ReadonlySet<K>) => {
    for (const k of keys) {
      const yes = others && !keys.some((x) => x !== k && exclude.has(x));
      map.set(k, (map.get(k) ?? 0) + (yes ? 1 : 0));
    }
  };
  for (const b of population) {
    const p = passes(b);
    bump(out.epics, epicAncestors(b, ctx.byId), allPass(p, "epic"), excluded.epics);
    bump(out.buckets, bucketKeys(b, ctx.buckets), allPass(p, "bucket"), excluded.buckets);
    bump(out.labels, plainLabels(b, ctx.buckets), allPass(p, "label"), excluded.labels);
    bump(out.types, [b.issue_type], allPass(p, "type"), excluded.types);
    bump(out.priorities, [b.priority], allPass(p, "priority"), excluded.priorities);
    bump(out.assignees, [assigneeKey(b)], allPass(p, "assignee"), excluded.assignees);
    if (allPass(p, "linked") && isLinked(b, ctx.links)) out.linked++;
  }
  return out;
}

// ── URL query string ────────────────────────────────────────────────────────
// ?q=text&epic=<id>&bucket=<label>&label=<label>&type=<type>&priority=0&assignee=<name>&linked=1
// Multi-value keys repeat; a leading "-" excludes the value (bucket=-b-side). "none" is No bucket /
// Unassigned; assignee "me" is config.me.

export interface UrlContext {
  me: string;
  buckets: Config["buckets"];
}

const URL_KEYS = ["q", "epic", "bucket", "label", "type", "priority", "assignee", "linked"] as const;
const NONE = "none";
const EXCLUDE = "-";

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

/** One multi-select's picks from its repeated key. `parse` maps a value to its keys ([] drops it). An exclude wins over an include of the same value. */
function readPicks<T>(params: URLSearchParams, key: string, parse: (v: string) => T[]): Picks<T> {
  const include: T[] = [];
  const exclude: T[] = [];
  for (const raw of params.getAll(key)) {
    const out = raw.trim().startsWith(EXCLUDE);
    const v = (out ? raw.trim().slice(EXCLUDE.length) : raw).trim();
    if (v) (out ? exclude : include).push(...parse(v));
  }
  const ex = uniq(exclude);
  return { include: uniq(include).filter((v) => !ex.includes(v)), exclude: ex };
}

function writePicks<T>(out: URLSearchParams, key: string, p: Picks<T>, show: (v: T) => string): void {
  for (const v of p.include) out.append(key, show(v));
  for (const v of p.exclude) out.append(key, EXCLUDE + show(v));
}

const sorted = (p: Picks<number>): Picks<number> => ({
  include: [...p.include].sort(),
  exclude: [...p.exclude].sort(),
});

/** Filter state from a query string (e.g. location.search). Unknown keys and invalid values are ignored. */
export function filterFromParams(search: URLSearchParams | string, ctx: UrlContext): FilterState {
  const params = new URLSearchParams(search);
  const isBucket = (v: string) => isBucketLabel(v, ctx.buckets);
  return {
    query: params.get("q") ?? "",
    epics: readPicks(params, "epic", (v) => [v]),
    buckets: readPicks(params, "bucket", (v) =>
      v === NONE ? [NO_BUCKET] : ctx.buckets.from === "id" || isBucket(v) ? [v] : [],
    ),
    labels: readPicks(params, "label", (v) => (isBucket(v) ? [] : [v])),
    types: readPicks(params, "type", (v) => [v]),
    priorities: readPicks(params, "priority", (v) => (/^[0-4]$/.test(v) ? [Number(v)] : [])),
    assignees: readPicks(params, "assignee", (v) =>
      v === NONE ? [NO_ASSIGNEE] : v === "me" ? (ctx.me ? [ctx.me] : []) : [v],
    ),
    linked: params.get("linked") === "1",
  };
}

/** `base` with the filter keys replaced by the state's (other keys kept). Empty filters write nothing. */
export function filterToParams(f: FilterState, base: URLSearchParams | string, ctx: UrlContext): URLSearchParams {
  const out = new URLSearchParams(base);
  for (const k of URL_KEYS) out.delete(k);
  if (f.query.trim()) out.set("q", f.query);
  const same = (v: string) => v;
  writePicks(out, "epic", f.epics, same);
  writePicks(out, "bucket", f.buckets, (b) => (b === NO_BUCKET ? NONE : b));
  writePicks(out, "label", f.labels, same);
  writePicks(out, "type", f.types, same);
  writePicks(out, "priority", sorted(f.priorities), String);
  writePicks(out, "assignee", f.assignees, (a) => (a === NO_ASSIGNEE ? NONE : ctx.me && a === ctx.me ? "me" : a));
  if (f.linked) out.set("linked", "1");
  return out;
}
