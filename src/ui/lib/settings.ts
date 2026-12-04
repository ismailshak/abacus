/**
 * The settings dialog's form (SettingsDialog.svelte) and how it becomes a PUT /api/config body, plus how a
 * saved config is applied to the live one. Most of it is pure, so it can be tested; `saveSettings` is the one
 * PUT /api/config client, used by the dialog and the drawer, and so does I/O.
 *
 * The form holds every field as the user sees it. `settingsUpdate` sends only what differs from the
 * running config; the server writes it to config.json, removing a key put back to its default. A cleared
 * field means "back to the default": an empty number or status name is sent as null.
 */
import type { Scheme } from "../../shared/theme-choice.ts";
import type { Config, SettingsAttentionKey, SettingsResponse, SettingsUpdate } from "../../shared/types.ts";
import { errorMessage } from "./api-error.ts";

type BoardSettings = Omit<Config["board"], "lanes">;

export interface SettingsForm {
  theme: string;
  colorScheme: Scheme;
  me: string;
  allowOthersBeadStatusChanges: boolean;
  /** Numbers are null while their field is empty. */
  board: { [K in keyof BoardSettings]: BoardSettings[K] extends number ? number | null : BoardSettings[K] };
  attention: {
    [K in SettingsAttentionKey]: Config["attention"][K] extends number ? number | null : Config["attention"][K];
  };
  digest: { on: boolean; at: string; workdaysOnly: boolean; overdue: boolean };
  /** One row per status; an empty name goes back to the default. */
  statusNames: { status: string; name: string }[];
  /** P0 first. */
  priorities: string[];
  /** One row per bucket; an empty name drops it from buckets.names (the label shows as is). */
  bucketNames: { bucket: string; name: string }[];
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
  "showWaiting",
  "dockBadge",
] as const satisfies readonly SettingsAttentionKey[];

const byName = (a: string, b: string) => a.localeCompare(b);

/**
 * The form for `config`. `statuses` are the statuses bd knows, listed after the named ones; `buckets` are the
 * buckets in use, listed with the named ones.
 */
export function settingsForm(config: Config, statuses: readonly string[], buckets: readonly string[]): SettingsForm {
  const named = Object.keys(config.statusNames);
  return {
    theme: config.theme,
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
    })),
    priorities: [...config.priorities],
    bucketNames: [...new Set([...Object.keys(config.buckets.names), ...buckets])]
      .sort(byName)
      .map((bucket) => ({ bucket, name: config.buckets.names[bucket] ?? "" })),
  };
}

/** A problem to fix before the form can be saved, or null. The server checks everything else. */
export function formProblem(form: SettingsForm): string | null {
  if (form.digest.on && form.digest.at === "") return "Choose a time for the daily digest.";
  if (form.priorities.some((p) => p.trim() === "")) return "Every priority needs a name.";
  return null;
}

/** The changes in `form` against `config`, as a PUT /api/config body. Empty when nothing changed. */
export function settingsUpdate(form: SettingsForm, config: Config): SettingsUpdate {
  const out: SettingsUpdate = {};
  if (form.theme !== config.theme) out.theme = form.theme;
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
  for (const { status, name } of form.statusNames) {
    const next = name.trim();
    if (next === (config.statusNames[status] ?? "")) continue;
    statusNames[status] = next === "" ? null : next;
  }
  if (Object.keys(statusNames).length > 0) out.statusNames = statusNames;

  const priorities = form.priorities.map((p) => p.trim());
  if (priorities.some((p, i) => p !== config.priorities[i]) || priorities.length !== config.priorities.length)
    out.priorities = priorities;

  const names: Record<string, string> = {};
  for (const { bucket, name } of form.bucketNames) if (name.trim() !== "") names[bucket] = name.trim();
  if (!sameRecord(names, config.buckets.names)) out.buckets = { names };

  return out;
}

/**
 * PUT /api/config. Resolves with the saved config; rejects with a message fit to show: the server's reason
 * when it refused the change, or that it couldn't be reached.
 */
export async function saveSettings(update: SettingsUpdate): Promise<SettingsResponse> {
  let res: Response;
  try {
    res = await fetch("/api/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(update),
    });
  } catch {
    throw new Error("Couldn't reach the server; nothing was saved.");
  }
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as SettingsResponse;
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
