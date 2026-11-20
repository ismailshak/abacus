/**
 * The settings dialog's form (SettingsDialog.svelte) and how it becomes a PUT /api/config body, plus how a
 * saved config is applied to the live one. Pure, so it can be tested.
 *
 * The form holds every field as the user sees it. `settingsUpdate` sends only what differs from the
 * running config; the server writes it to config.json, removing a key put back to its default. A cleared
 * field means "back to the default": an empty number or status name is sent as null.
 */
import { canonicalTheme, type Scheme } from "../../shared/theme-choice.ts";
import type { Config, SettingsUpdate } from "../../shared/types.ts";

type BoardSettings = Omit<Config["board"], "lanes">;

export interface SettingsForm {
  theme: string;
  colorScheme: Scheme;
  me: string;
  allowOthersBeadStatusChanges: boolean;
  /** Numbers are null while their field is empty. */
  board: { [K in keyof BoardSettings]: BoardSettings[K] extends number ? number | null : BoardSettings[K] };
  attention: {
    [K in keyof Config["attention"]]: Config["attention"][K] extends number ? number | null : Config["attention"][K];
  };
  digest: { on: boolean; at: string; workdaysOnly: boolean; overdue: boolean };
  /** One row per status; an empty name goes back to the default. */
  statusNames: StatusRow[];
  /** P0 first. */
  priorities: string[];
  /** One row per bucket; an empty name drops it from buckets.names (the label shows as is). */
  bucketNames: BucketRow[];
}

/**
 * A row of a names list. `known` rows are a status bd has or a bucket in use: removing one only clears its
 * name, so the row stays. Others (named in config.json only, or just added) are dropped. `added` rows have
 * an editable key.
 */
interface NameRow {
  name: string;
  known: boolean;
  added?: boolean;
}
export interface StatusRow extends NameRow {
  status: string;
}
export interface BucketRow extends NameRow {
  bucket: string;
}

const BOARD_KEYS = [
  "density",
  "doneWindowDays",
  "showEpicCards",
  "showEpicTags",
  "showBuckets",
  "showExternalRefs",
  "showDeferred",
] as const satisfies readonly (keyof BoardSettings)[];
const ATTENTION_KEYS = [
  "dueSoonDays",
  "staleActiveDays",
  "staleOpenDays",
  "dockBadge",
] as const satisfies readonly (keyof Config["attention"])[];

const byName = (a: string, b: string) => a.localeCompare(b);

/**
 * The form for `config`. `statuses` are the statuses bd knows, listed after the named ones; `buckets` are the
 * buckets in use, listed with the named ones.
 */
export function settingsForm(config: Config, statuses: readonly string[], buckets: readonly string[]): SettingsForm {
  const named = Object.keys(config.statusNames);
  return {
    theme: canonicalTheme(config.theme),
    colorScheme: config.colorScheme,
    me: config.me,
    allowOthersBeadStatusChanges: config.allowOthersBeadStatusChanges,
    board: Object.fromEntries(BOARD_KEYS.map((k) => [k, config.board[k]])) as SettingsForm["board"],
    attention: Object.fromEntries(ATTENTION_KEYS.map((k) => [k, config.attention[k]])) as SettingsForm["attention"],
    digest: {
      on: config.digest !== undefined,
      at: config.digest?.at ?? "",
      workdaysOnly: config.digest?.workdaysOnly ?? true,
      overdue: config.digest?.overdue ?? true,
    },
    statusNames: [...named, ...statuses.filter((s) => !named.includes(s))].map((status) => ({
      status,
      name: config.statusNames[status] ?? "",
      known: statuses.includes(status),
    })),
    priorities: [...config.priorities],
    bucketNames: [...new Set([...Object.keys(config.buckets.names), ...buckets])]
      .sort(byName)
      .map((bucket) => ({ bucket, name: config.buckets.names[bucket] ?? "", known: buckets.includes(bucket) })),
  };
}

/** Remove a row from a names list: a known one just loses its name; any other leaves the list. */
export function removeNameRow<T extends NameRow>(rows: T[], row: T): void {
  if (row.known) row.name = "";
  else rows.splice(rows.indexOf(row), 1);
}

/** Add an empty status row to fill in. */
export function addStatusRow(form: SettingsForm): void {
  form.statusNames.push({ status: "", name: "", known: false, added: true });
}

/** Add a bucket row to fill in, its key started with the bucket prefix. */
export function addBucketRow(form: SettingsForm, config: Config): void {
  form.bucketNames.push({ bucket: bucketPrefix(config), name: "", known: false, added: true });
}

/** The prefix a bucket key must start with, "" when it can be anything. */
const bucketPrefix = (config: Config): string => (config.buckets.from === "id" ? "" : config.buckets.prefix);

/** Why the added rows of one list can't be saved, or null. An added row with no key and no name is ignored. */
function addedProblem(
  kind: string,
  rows: { key: string; name: string; added?: boolean }[],
  prefix: string,
): string | null {
  for (const row of rows) {
    if (!row.added) continue;
    const key = row.key.trim();
    if (key === "" || key === prefix) {
      if (row.name.trim() !== "") return `Give the new ${kind} a key.`;
      continue;
    }
    if (!key.startsWith(prefix)) return `A bucket key starts with ${prefix}.`;
    if (rows.some((r) => r !== row && r.key.trim() === key)) return `${key} is already listed.`;
  }
  return null;
}

/** A problem to fix before the form can be saved, or null. The server checks everything else. */
export function formProblem(form: SettingsForm, config: Config): string | null {
  if (form.digest.on && form.digest.at === "") return "Choose a time for the daily digest.";
  if (form.priorities.some((p) => p.trim() === "")) return "Every priority needs a name.";
  return (
    addedProblem(
      "status",
      form.statusNames.map((r) => ({ key: r.status, name: r.name, added: r.added })),
      "",
    ) ??
    addedProblem(
      "bucket",
      form.bucketNames.map((r) => ({ key: r.bucket, name: r.name, added: r.added })),
      bucketPrefix(config),
    )
  );
}

/** The changes in `form` against `config`, as a PUT /api/config body. Empty when nothing changed. */
export function settingsUpdate(form: SettingsForm, config: Config): SettingsUpdate {
  const out: SettingsUpdate = {};
  if (form.theme !== canonicalTheme(config.theme)) out.theme = form.theme;
  if (form.colorScheme !== config.colorScheme) out.colorScheme = form.colorScheme;
  const me = form.me.trim();
  if (me !== config.me) out.me = me;
  if (form.allowOthersBeadStatusChanges !== config.allowOthersBeadStatusChanges)
    out.allowOthersBeadStatusChanges = form.allowOthersBeadStatusChanges;

  const board: Record<string, unknown> = {};
  // An emptied number field can read as undefined as well as null; both mean the default.
  for (const k of BOARD_KEYS) if ((form.board[k] ?? null) !== config.board[k]) board[k] = form.board[k] ?? null;
  if (Object.keys(board).length > 0) out.board = board as SettingsUpdate["board"];
  const attention: Record<string, unknown> = {};
  for (const k of ATTENTION_KEYS)
    if ((form.attention[k] ?? null) !== config.attention[k]) attention[k] = form.attention[k] ?? null;
  if (Object.keys(attention).length > 0) out.attention = attention as SettingsUpdate["attention"];

  if (!form.digest.on) {
    if (config.digest !== undefined) out.digest = null;
  } else {
    const was = config.digest;
    const digest: NonNullable<SettingsUpdate["digest"]> = {};
    if (form.digest.at !== was?.at) digest.at = form.digest.at;
    if (was === undefined || form.digest.workdaysOnly !== (was.workdaysOnly ?? true))
      digest.workdaysOnly = form.digest.workdaysOnly;
    if (was === undefined || form.digest.overdue !== (was.overdue ?? true)) digest.overdue = form.digest.overdue;
    if (Object.keys(digest).length > 0) out.digest = digest;
  }

  const statusNames: Record<string, string | null> = {};
  const listed = new Set<string>();
  for (const row of form.statusNames) {
    const status = row.status.trim();
    if (status === "") continue;
    listed.add(status);
    const next = row.name.trim();
    if (next === (config.statusNames[status] ?? "")) continue;
    statusNames[status] = next === "" ? null : next;
  }
  // A name whose row was removed goes back to the default.
  for (const status of Object.keys(config.statusNames)) if (!listed.has(status)) statusNames[status] = null;
  if (Object.keys(statusNames).length > 0) out.statusNames = statusNames;

  const priorities = form.priorities.map((p) => p.trim());
  if (priorities.some((p, i) => p !== config.priorities[i]) || priorities.length !== config.priorities.length)
    out.priorities = priorities;

  const names: Record<string, string> = {};
  for (const { bucket, name } of form.bucketNames)
    if (bucket.trim() !== "" && name.trim() !== "") names[bucket.trim()] = name.trim();
  if (!sameRecord(names, config.buckets.names)) out.buckets = { names };

  return out;
}

export const isEmptyUpdate = (u: SettingsUpdate): boolean => Object.keys(u).length === 0;

function sameRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Make `target` equal `source` by writing only the leaves that differ and deleting keys `source` lacks. Objects
 * are kept, not replaced, so with a reactive `target` only what reads a changed leaf updates. Arrays are
 * replaced whole when any item differs.
 */
export function assignDeep(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(target)) if (!(key in source)) delete target[key];
  for (const [key, value] of Object.entries(source)) {
    const cur = target[key];
    if (isObject(cur) && isObject(value)) assignDeep(cur, value);
    else if (Array.isArray(cur) && Array.isArray(value)) {
      if (JSON.stringify(cur) !== JSON.stringify(value)) target[key] = value;
    } else if (cur !== value) target[key] = value;
  }
}
