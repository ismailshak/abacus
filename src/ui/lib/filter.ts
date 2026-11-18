/**
 * Pure search and filter logic: which beads match a FilterState, the search
 * snippet a card shows, and faceted counts for the filter popovers. No DOM,
 * no Svelte. The reactive state lives in filters.svelte.ts.
 *
 * Search: whitespace-separated terms, case-insensitive, all must match (AND),
 * each anywhere across id, title and the four text fields. Filters: different
 * facets combine with AND, values inside one multi-select with OR.
 */
import { bucketsOf, isBucketLabel } from "../../shared/graph.ts";
import type { Bead, Config, LinkRule, TextField } from "../../shared/types.ts";
import { linkFor } from "./links.ts";

/** The "No bucket" option of the bucket filter (never a real label). */
export const NO_BUCKET = "";
/** The "Unassigned" option of the assignee filter. */
export const NO_ASSIGNEE = "";

export interface FilterState {
  query: string;
  /** Epic ids: keep only their descendants. */
  epics: string[];
  /** Bucket labels, or NO_BUCKET. */
  buckets: string[];
  /** Labels that are not buckets. */
  labels: string[];
  /** Issue types (bug, feature, task, ...). */
  types: string[];
  priorities: number[];
  /** Assignee names, or NO_ASSIGNEE. */
  assignees: string[];
  /** Keep only beads with an external link. */
  linked: boolean;
}

export const emptyFilter = (): FilterState => ({
  query: "",
  epics: [],
  buckets: [],
  labels: [],
  types: [],
  priorities: [],
  assignees: [],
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
    f.epics.length > 0 ||
    f.buckets.length > 0 ||
    f.labels.length > 0 ||
    f.types.length > 0 ||
    f.priorities.length > 0 ||
    f.assignees.length > 0 ||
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
  const out: string[] = [];
  const seen = new Set([b.id]);
  for (let p = b.parent; p !== null && !seen.has(p);) {
    seen.add(p);
    const x = byId.get(p);
    if (!x) break;
    if (x.issue_type === "epic") out.push(x.id);
    p = x.parent;
  }
  return out;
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

/** A matcher with the terms parsed and the value sets built once. */
export function compileFilter(f: FilterState, ctx: FilterContext): (b: Bead) => Passes {
  const terms = parseTerms(f.query);
  const epics = new Set(f.epics);
  const assignees = new Set(f.assignees);
  const buckets = new Set(f.buckets);
  const labels = new Set(f.labels);
  const types = new Set(f.types);
  const priorities = new Set(f.priorities);
  return (b) => ({
    query: matchesTerms(b, terms),
    epic: epics.size === 0 || epicAncestors(b, ctx.byId).some((e) => epics.has(e)),
    bucket: buckets.size === 0 || bucketKeys(b, ctx.buckets).some((k) => buckets.has(k)),
    label: labels.size === 0 || b.labels.some((l) => labels.has(l)),
    type: types.size === 0 || types.has(b.issue_type),
    priority: priorities.size === 0 || priorities.has(b.priority),
    assignee: assignees.size === 0 || assignees.has(assigneeKey(b)),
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
  /** Per option key: beads that would match with that option chosen, given the other filters. Every option seen in the population has a key, possibly 0. */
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
  const bump = <K>(map: Map<K, number>, key: K, yes: boolean) => map.set(key, (map.get(key) ?? 0) + (yes ? 1 : 0));
  for (const b of population) {
    const p = passes(b);
    for (const e of epicAncestors(b, ctx.byId)) bump(out.epics, e, allPass(p, "epic"));
    for (const k of bucketKeys(b, ctx.buckets)) bump(out.buckets, k, allPass(p, "bucket"));
    for (const l of plainLabels(b, ctx.buckets)) bump(out.labels, l, allPass(p, "label"));
    bump(out.types, b.issue_type, allPass(p, "type"));
    bump(out.priorities, b.priority, allPass(p, "priority"));
    bump(out.assignees, assigneeKey(b), allPass(p, "assignee"));
    if (allPass(p, "linked") && isLinked(b, ctx.links)) out.linked++;
  }
  return out;
}

// ── URL query string ────────────────────────────────────────────────────────
// ?q=text&epic=<id>&bucket=<label>&label=<label>&type=<type>&priority=0&assignee=<name>&linked=1
// Multi-value keys repeat. "none" is No bucket / Unassigned; assignee "me" is config.me.

export interface UrlContext {
  me: string;
  buckets: Config["buckets"];
}

const URL_KEYS = ["q", "epic", "bucket", "label", "type", "priority", "assignee", "linked"] as const;
const NONE = "none";

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

/** Filter state from a query string (e.g. location.search). Unknown keys and invalid values are ignored. */
export function filterFromParams(search: URLSearchParams | string, ctx: UrlContext): FilterState {
  const params = new URLSearchParams(search);
  const all = (k: string) =>
    params
      .getAll(k)
      .map((v) => v.trim())
      .filter(Boolean);
  const isBucket = (v: string) => isBucketLabel(v, ctx.buckets);
  return {
    query: params.get("q") ?? "",
    epics: uniq(all("epic")),
    buckets: uniq(
      all("bucket").flatMap((v) => (v === NONE ? [NO_BUCKET] : ctx.buckets.from === "id" || isBucket(v) ? [v] : [])),
    ),
    labels: uniq(all("label").filter((v) => !isBucket(v))),
    types: uniq(all("type")),
    priorities: uniq(all("priority").flatMap((v) => (/^[0-4]$/.test(v) ? [Number(v)] : []))),
    assignees: uniq(
      all("assignee").flatMap((v) => (v === NONE ? [NO_ASSIGNEE] : v === "me" ? (ctx.me ? [ctx.me] : []) : [v])),
    ),
    linked: params.get("linked") === "1",
  };
}

/** `base` with the filter keys replaced by the state's (other keys kept). Empty filters write nothing. */
export function filterToParams(f: FilterState, base: URLSearchParams | string, ctx: UrlContext): URLSearchParams {
  const out = new URLSearchParams(base);
  for (const k of URL_KEYS) out.delete(k);
  if (f.query.trim()) out.set("q", f.query);
  for (const e of f.epics) out.append("epic", e);
  for (const b of f.buckets) out.append("bucket", b === NO_BUCKET ? NONE : b);
  for (const l of f.labels) out.append("label", l);
  for (const t of f.types) out.append("type", t);
  for (const p of [...f.priorities].sort()) out.append("priority", String(p));
  for (const a of f.assignees) out.append("assignee", a === NO_ASSIGNEE ? NONE : ctx.me && a === ctx.me ? "me" : a);
  if (f.linked) out.set("linked", "1");
  return out;
}
