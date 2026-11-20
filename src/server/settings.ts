/**
 * Saving the settings modal back to config.json. Only the settings the modal owns are touched, and only the ones
 * that changed: every other byte of the file (hooks, links, lanes, formatting, key order) stays as it was. A setting
 * put back to its default is removed from the file rather than written out, so the file only holds overrides.
 */
import { findNodeAtLocation, parseTree, type Node } from "jsonc-parser";
import configSchema from "../../schemas/config.schema.json";
import type { Config, SettingsUpdate } from "../shared/types.ts";
import { canonicalTheme } from "../shared/theme-choice.ts";
import { ConfigError, configFileFor, configFromText, type Loaded } from "./config.ts";
import { DEFAULT_CONFIG } from "./defaults.ts";
import type { Runtime } from "./runtime.ts";

type Path = string[];

/** The settings the modal owns, by top-level key: the keys of a group, or true for a whole value. */
const OWNED: Record<keyof SettingsUpdate, true | readonly string[]> = {
  theme: true,
  colorScheme: true,
  me: true,
  allowOthersBeadStatusChanges: true,
  board: [
    "density",
    "doneWindowDays",
    "showEpicCards",
    "showEpicTags",
    "showBuckets",
    "showExternalRefs",
    "showDeferred",
  ],
  attention: ["dueSoonDays", "staleActiveDays", "staleOpenDays", "dockBadge"],
  digest: ["at", "workdaysOnly", "overdue"],
  statusNames: true,
  priorities: true,
  buckets: ["names"],
};

/** Defaults for digest keys that have one; `at` has none, and no digest key at all means the digest is off. */
const DIGEST_DEFAULTS: Record<string, unknown> = { workdaysOnly: true, overdue: true };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Checks the shape of a PUT /api/config body: an object of owned settings only. Values are checked later, by
 * validating the file they produce exactly as startup does. Throws ConfigError.
 */
export function parseSettingsUpdate(body: unknown): SettingsUpdate {
  if (!isPlainObject(body)) throw new ConfigError("settings must be a JSON object");
  const bad: string[] = [];
  for (const [key, value] of Object.entries(body)) {
    const owned = OWNED[key as keyof SettingsUpdate] as true | readonly string[] | undefined;
    if (owned === undefined) bad.push(`${key} can't be changed here; edit config.json`);
    else if (owned !== true && value !== null) {
      if (!isPlainObject(value)) bad.push(`${key} must be an object`);
      else
        for (const sub of Object.keys(value))
          if (!owned.includes(sub)) bad.push(`${key}.${sub} can't be changed here; edit config.json`);
    }
  }
  if ("statusNames" in body && !isPlainObject(body.statusNames)) bad.push("statusNames must be an object");
  if (bad.length > 0) throw new ConfigError(bad.join("\n"));
  return body as SettingsUpdate;
}

/** One change to the file: set `path` to `value`, or remove it (undefined). */
interface Change {
  path: Path;
  value: unknown;
}

/**
 * The file changes for `update` against the running config. A leaf is skipped when it equals what's in effect, removed
 * when it's null or equals the default, and set otherwise.
 */
function changesFor(update: SettingsUpdate, current: Config): Change[] {
  const out: Change[] = [];
  const leaf = (path: Path, value: unknown, effective: unknown, fallback: unknown): void => {
    if (value === undefined || equal(value, effective)) return;
    out.push({ path, value: value === null || equal(value, fallback) ? undefined : value });
  };
  const top = ["theme", "colorScheme", "me", "allowOthersBeadStatusChanges", "priorities"] as const;
  for (const key of top) {
    let value = update[key] as unknown;
    if (key === "theme" && typeof value === "string") value = canonicalTheme(value);
    leaf([key], value, current[key], DEFAULT_CONFIG[key]);
  }
  for (const group of ["board", "attention"] as const) {
    const values = (update[group] ?? {}) as Record<string, unknown>;
    const effective = current[group] as Record<string, unknown>;
    const defaults = DEFAULT_CONFIG[group] as Record<string, unknown>;
    for (const [key, value] of Object.entries(values)) leaf([group, key], value, effective[key], defaults[key]);
  }
  if (update.statusNames !== undefined) {
    for (const [key, value] of Object.entries(update.statusNames))
      leaf(["statusNames", key], value, current.statusNames[key], DEFAULT_CONFIG.statusNames[key]);
  }
  if (update.buckets?.names !== undefined) {
    leaf(["buckets", "names"], update.buckets.names, current.buckets.names, DEFAULT_CONFIG.buckets.names);
  }
  if (update.digest === null) {
    if (current.digest !== undefined) out.push({ path: ["digest"], value: undefined });
  } else if (update.digest !== undefined) {
    const effective = (current.digest ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(update.digest)) {
      const fallback = DIGEST_DEFAULTS[key];
      leaf(["digest", key], value, effective[key] ?? fallback, fallback);
    }
  }
  return out;
}

// ── Text edits ──────────────────────────────────────────────────────────────
// jsonc-parser locates the nodes; the edits themselves are made here so that removing or adding one key never
// reflows its neighbours (jsonc-parser's own formatter would, and its removals leave `{"next"` behind).

/** Lines longer than this are expanded, as Prettier's default would. */
const WIDTH = 80;

function lineStart(text: string, offset: number): number {
  return text.lastIndexOf("\n", offset - 1) + 1;
}

function indentAt(text: string, offset: number): string {
  return /^[ \t]*/.exec(text.slice(lineStart(text, offset)))?.[0] ?? "";
}

function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(", ")}]`;
  if (isPlainObject(value)) {
    const entries = Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`);
    return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
  }
  return JSON.stringify(value);
}

/** `value` as JSON written at `column` on a line indented by `indent`: on one line when it fits, else expanded. */
function format(value: unknown, indent: string, column: number): string {
  const one = inline(value);
  if (column + one.length + 1 <= WIDTH || (!Array.isArray(value) && !isPlainObject(value))) return one;
  const inner = `${indent}  `;
  const items = Array.isArray(value)
    ? value.map((v) => inner + format(v, inner, inner.length))
    : Object.entries(value as Record<string, unknown>).map(([k, v]) => {
        const head = `${inner}${JSON.stringify(k)}: `;
        return head + format(v, inner, head.length);
      });
  if (items.length === 0) return one;
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  return `${open}\n${items.join(",\n")}\n${indent}${close}`;
}

function splice(text: string, start: number, end: number, insert: string): string {
  return text.slice(0, start) + insert + text.slice(end);
}

/** Where keys go when added: the order the schema lists them in, which is the order the README documents them in. */
function keyOrder(path: Path): string[] {
  let schema = configSchema as { properties?: Record<string, unknown> };
  for (const key of path) schema = (schema.properties?.[key] ?? {}) as typeof schema;
  return Object.keys(schema.properties ?? {});
}

function propertyText(text: string, key: string, value: unknown, at: number, multiline: boolean): string {
  const head = `${JSON.stringify(key)}: `;
  const indent = multiline ? indentAt(text, at) : "";
  return head + format(value, indent, multiline ? indent.length + head.length : 0);
}

/** Adds `key` to the object `obj`, after the last key that sorts before it in the schema's order (else last). */
function insertProperty(text: string, obj: Node, objPath: Path, key: string, value: unknown): string {
  const props = obj.children ?? [];
  const objIndent = indentAt(text, obj.offset);
  if (props.length === 0) {
    const inner = `${objIndent}  `;
    const head = `${inner}${JSON.stringify(key)}: `;
    const body = `{\n${head}${format(value, inner, head.length)}\n${objIndent}}`;
    return splice(text, obj.offset, obj.offset + obj.length, body);
  }
  const first = props[0] as Node;
  const multiline = text.slice(obj.offset, first.offset).includes("\n");
  const order = keyOrder(objPath);
  const rank = order.indexOf(key);
  const before = rank < 0 ? [] : props.filter((p) => order.indexOf(String(p.children?.[0]?.value)) < rank);
  const after = rank < 0 ? props.at(-1) : before.at(-1);
  if (after === undefined) {
    const sep = multiline ? `\n${indentAt(text, first.offset)}` : " ";
    return splice(
      text,
      first.offset,
      first.offset,
      `${propertyText(text, key, value, first.offset, multiline)},${sep}`,
    );
  }
  const end = after.offset + after.length;
  const sep = multiline ? `\n${indentAt(text, after.offset)}` : " ";
  return splice(text, end, end, `,${sep}${propertyText(text, key, value, after.offset, multiline)}`);
}

/** Removes the property or array element `prop` and the comma that separated it from a neighbour. */
function removeProperty(text: string, prop: Node): string {
  const obj = prop.parent as Node;
  const props = obj.children ?? [];
  const i = props.indexOf(prop);
  const prev = props[i - 1];
  const next = props[i + 1];
  if (prev !== undefined) return splice(text, prev.offset + prev.length, prop.offset + prop.length, "");
  if (next !== undefined) return splice(text, prop.offset, next.offset, "");
  return splice(text, obj.offset + 1, obj.offset + obj.length - 1, "");
}

function tree(text: string): Node {
  const root = parseTree(text);
  if (root?.type !== "object") throw new ConfigError("config.json must be a JSON object");
  return root;
}

function setPath(text: string, path: Path, value: unknown): string {
  const root = tree(text);
  const node = findNodeAtLocation(root, path);
  if (node !== undefined) {
    const prop = node.parent as Node;
    const indent = indentAt(text, prop.offset);
    return splice(
      text,
      node.offset,
      node.offset + node.length,
      format(value, indent, node.offset - lineStart(text, node.offset)),
    );
  }
  // Find the deepest object that exists, then add the rest of the path to it as nested objects.
  let depth = path.length - 1;
  let parent = depth === 0 ? root : findNodeAtLocation(root, path.slice(0, depth));
  while (parent === undefined) {
    depth -= 1;
    parent = depth === 0 ? root : findNodeAtLocation(root, path.slice(0, depth));
  }
  if (parent.type !== "object") throw new ConfigError(`${path.slice(0, depth).join(".")} must be an object`);
  const nested = path.slice(depth + 1).reduceRight<unknown>((v, key) => ({ [key]: v }), value);
  return insertProperty(text, parent, path.slice(0, depth), path[depth] as string, nested);
}

/** Removes `path`, then any object above it (not the root) that the removal left empty. */
function removePath(text: string, path: Path): string {
  const node = findNodeAtLocation(tree(text), path);
  if (node === undefined) return text;
  const next = removeProperty(text, node.parent as Node);
  if (path.length <= 1) return next;
  const parent = findNodeAtLocation(tree(next), path.slice(0, -1));
  return parent?.type === "object" && (parent.children ?? []).length === 0 ? removePath(next, path.slice(0, -1)) : next;
}

/**
 * Keys of `buckets.names` are bucket labels and its value replaces the default map whole, so a change to it is
 * applied key by key when the file already has a map: the entries that didn't change keep their place and format.
 */
function setNames(text: string, names: Record<string, string>): string {
  const existing = findNodeAtLocation(tree(text), ["buckets", "names"]);
  if (existing?.type !== "object") return setPath(text, ["buckets", "names"], names);
  let out = text;
  const now = Object.fromEntries(
    (existing.children ?? []).map((p) => [String(p.children?.[0]?.value), p.children?.[1]?.value as unknown]),
  );
  for (const key of Object.keys(now)) {
    if (!(key in names))
      out = removeProperty(out, findNodeAtLocation(tree(out), ["buckets", "names", key])?.parent as Node);
  }
  for (const [key, value] of Object.entries(names)) {
    if (!equal(now[key], value)) out = setPath(out, ["buckets", "names", key], value);
  }
  return out;
}

/**
 * A list (priorities) changes element by element when the file already has one: a changed element has just its
 * value replaced, extra ones are removed with their comma, and new ones go after the last, laid out like it.
 */
function setList(text: string, path: Path, list: readonly unknown[]): string {
  const existing = findNodeAtLocation(tree(text), path);
  if (existing?.type !== "array" || (existing.children ?? []).length === 0) return setPath(text, path, list);
  const items = existing.children ?? [];
  const now = items.map((n) => n.value as unknown);
  const multiline = text.slice(existing.offset, (items[0] as Node).offset).includes("\n");
  let out = text;
  // From the end, so the offsets of earlier elements stay valid.
  if (list.length > items.length) {
    const last = items.at(-1) as Node;
    const sep = multiline ? `\n${indentAt(text, last.offset)}` : " ";
    const added = list.slice(items.length).map((v) => `,${sep}${inline(v)}`);
    out = splice(out, last.offset + last.length, last.offset + last.length, added.join(""));
  }
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const node = findNodeAtLocation(tree(out), [...path, i]) as Node;
    if (i >= list.length) out = removeProperty(out, node);
    else if (!equal(now[i], list[i])) out = splice(out, node.offset, node.offset + node.length, inline(list[i]));
  }
  return out;
}

/** An empty file, as a new config.json starts. */
const EMPTY = "{}\n";

/**
 * config.json's text with `update` applied, or null when nothing changes. `text` is the file as it is now (null: no
 * file yet) and `current` the config in effect. Throws ConfigError for a body that isn't owned settings.
 */
export function applySettings(text: string | null, current: Config, update: SettingsUpdate): string | null {
  const changes = changesFor(update, current);
  if (changes.length === 0) return null;
  let out = text === null || text.trim() === "" ? EMPTY : text;
  for (const { path, value } of changes) {
    if (value === undefined) out = removePath(out, path);
    else if (path.join(".") === "buckets.names") out = setNames(out, value as Record<string, string>);
    else if (Array.isArray(value)) out = setList(out, path, value);
    else out = setPath(out, path, value);
  }
  // The update can differ from the config in effect yet match the file (a hand edit not yet loaded): no write.
  return out === text ? null : out;
}

/** `running` with the owned settings taken from `saved`. The rest (lanes, hooks, beadsDir, ...) needs a restart. */
export function withOwnedSettings(running: Config, saved: Config): Config {
  const next: Config = {
    ...running,
    theme: saved.theme,
    colorScheme: saved.colorScheme,
    me: saved.me,
    allowOthersBeadStatusChanges: saved.allowOthersBeadStatusChanges,
    board: { ...saved.board, lanes: running.board.lanes },
    attention: saved.attention,
    statusNames: saved.statusNames,
    priorities: saved.priorities,
    buckets: { ...running.buckets, names: saved.buckets.names },
  };
  if (saved.digest === undefined) delete next.digest;
  else next.digest = saved.digest;
  return next;
}

/**
 * Save `update` to config.json and apply it to `loaded` (so /api/config, /api/themes and /theme.css serve it). The new
 * file is checked exactly as startup checks it before it is written; on a ConfigError nothing is written. Writes
 * through a symlinked file or directory. Returns the config before and after; the same object when nothing changed.
 */
export async function saveSettings(
  runtime: Runtime,
  loaded: Pick<Loaded, "config" | "themeBundle" | "themes">,
  update: SettingsUpdate,
): Promise<{ before: Config; config: Config }> {
  const before = loaded.config;
  const file = configFileFor(runtime);
  const next = applySettings(await runtime.readTextFile(file), before, update);
  if (next === null) return { before, config: before };
  const saved = await configFromText(runtime, next);
  await runtime.writeTextFile(file, next);
  loaded.config = withOwnedSettings(before, saved.config);
  loaded.themes = saved.themes;
  loaded.themeBundle = saved.themeBundle;
  return { before, config: loaded.config };
}
