import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import configSchema from "../../schemas/config.schema.json";
import themeSchema from "../../schemas/theme.schema.json";
import { HOOK_PLACEHOLDERS } from "../shared/hooks.ts";
import { expandHome, isMetadataField, regexError, unknownPlaceholders, usesGroups } from "../shared/template.ts";
import { canonicalTheme } from "../shared/theme-choice.ts";
import type { Config, Theme, ThemesResponse } from "../shared/types.ts";
import { BUILTIN_THEMES } from "./builtin-themes.ts";
import { DEFAULT_CONFIG } from "./defaults.ts";
import type { Runtime } from "./runtime.ts";
import { buildTheme, fontFileNames, fontMime, type FontFile, type ThemeBundle } from "./theme.ts";

/** A problem with local config or a theme. The message is user-facing. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

export interface Loaded {
  config: Config;
  theme: Theme;
  /** The configured theme compiled for serving: /theme.css, warnings, local font files. */
  themeBundle: ThemeBundle;
  /** Every theme the browser can choose, including the configured one. */
  themes: ThemeCatalog;
  configDir: string;
}

const ajv = new Ajv({ allErrors: true, verbose: true });
const validateConfigSchema = ajv.compile(configSchema);
const validateThemeSchema = ajv.compile(themeSchema);

/** Keys (dotted) whose objects are replaced rather than merged by local config. */
const REPLACE_PATHS = new Set(["buckets.names"]);

export { expandHome };

/** `path` with the home directory written as `~`, for messages. */
export function tildify(path: string, home: string): string {
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

export function configDirFor(runtime: Runtime): string {
  const home = runtime.homeDir();
  const override = runtime.env("ABACUS_CONFIG");
  return expandHome(override && override.length > 0 ? override : `${home}/.config/abacus`, home);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Deep-merge `over` onto `base`: objects merge, arrays and scalars replace. */
export function merge(base: unknown, over: unknown, path = ""): unknown {
  if (!isPlainObject(base) || !isPlainObject(over) || REPLACE_PATHS.has(path)) return over;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    out[key] = key in base ? merge(base[key], value, path ? `${path}.${key}` : key) : value;
  }
  return out;
}

/**
 * Retired keys, with what replaced them, so an old config fails with a pointer instead of a bare "not a known
 * key". Array positions are written `[]` here and match any index: "links[].reminders" covers "links[0].reminders".
 */
const RETIRED_KEYS: Record<string, string> = {
  "board.showEpics": "board.showEpicCards (epics as cards) and board.showEpicTags (epic tags on child cards)",
  "links[].reminders": "hooks (see docs/config.md)",
};

/** "/links/0/match" -> "links[0].match" */
function keyPath(instancePath: string): string {
  return instancePath
    .split("/")
    .slice(1)
    .map((seg) => seg.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce((acc, seg) => (/^\d+$/.test(seg) ? `${acc}[${seg}]` : acc ? `${acc}.${seg}` : seg), "");
}

function describe(err: ErrorObject): string {
  const parent = err.parentSchema as { type?: string } | undefined;
  const join = (a: string, b: string) => (a ? `${a}.${b}` : b);
  switch (err.keyword) {
    case "additionalProperties": {
      const key = join(keyPath(err.instancePath), String(err.params.additionalProperty));
      const replacement = RETIRED_KEYS[key.replace(/\[\d+\]/g, "[]")];
      return replacement ? `${key} was replaced by ${replacement}` : `${key} is not a known key`;
    }
    case "required":
      return `${join(keyPath(err.instancePath), String(err.params.missingProperty))} is required`;
    case "minimum":
    case "maximum": {
      const kind = parent?.type === "integer" ? "an integer" : "a number";
      const op = err.keyword === "minimum" ? ">=" : "<=";
      return `${keyPath(err.instancePath)} must be ${kind} ${op} ${err.params.limit}`;
    }
    case "type": {
      const t = Array.isArray(err.params.type) ? err.params.type.join(" or ") : String(err.params.type);
      const article = /^[aeiou]/.test(t) ? "an" : "a";
      return `${keyPath(err.instancePath) || "(root)"} must be ${article} ${t}`;
    }
    case "pattern":
      if (keyPath(err.instancePath) === "digest.at")
        return `digest.at must be a 24-hour time "HH:MM", e.g. "16:30" (it is ${JSON.stringify(err.data)})`;
      return `${keyPath(err.instancePath)} ${err.message ?? "is invalid"}`;
    case "enum":
      return `${keyPath(err.instancePath)} must be one of: ${(err.params.allowedValues as unknown[]).join(", ")}`;
    default:
      return `${keyPath(err.instancePath) || "(root)"} ${err.message ?? "is invalid"}`;
  }
}

function validate<T>(fn: ValidateFunction, data: unknown, label: string): T {
  if (fn(data)) return data as T;
  const messages = [...new Set((fn.errors ?? []).map(describe))];
  throw new ConfigError(messages.map((m) => `${label}: ${m}`).join("\n"));
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ConfigError(`${label}: invalid JSON (${e instanceof Error ? e.message : String(e)})`);
  }
}

function checkBucketMatch(match: string, label: string): void {
  const err = regexError(match);
  if (err !== null) throw new ConfigError(`${label}: buckets.match is not a valid regular expression (${err})`);
  if ((new RegExp(match + "|").exec("")?.length ?? 1) - 1 < 1)
    throw new ConfigError(`${label}: buckets.match needs a capture group; group 1 is the bucket`);
}

function checkLinkRules(config: Config, label: string): void {
  const bad: string[] = [];
  config.links.forEach((rule, i) => {
    const err = regexError(rule.match);
    if (err !== null) bad.push(`${label}: links[${i}].match is not a valid regular expression (${err})`);
    if (rule.card !== undefined && !isMetadataField(rule.from))
      bad.push(`${label}: links[${i}].card only applies to metadata.<key> rules (external_ref has its own marker)`);
  });
  if (bad.length > 0) throw new ConfigError(bad.join("\n"));
}

/**
 * Hook semantics the schema cannot express: `match` compiles, lane filters name real lanes, `command` uses only
 * known placeholders, and regex groups need a `match`. Runs after the merge so custom lanes count.
 */
function checkHooks(config: Config, label: string): void {
  const laneKeys = config.board.lanes.map((l) => l.key);
  const bad: string[] = [];
  config.hooks.forEach((hook, i) => {
    const at = `${label}: hooks[${i}]`;
    if (hook.match !== undefined) {
      const err = regexError(hook.match);
      if (err !== null) bad.push(`${at}.match is not a valid regular expression (${err})`);
    }
    for (const key of ["fromLane", "toLane"] as const) {
      hook[key]?.forEach((lane, j) => {
        if (!laneKeys.includes(lane))
          bad.push(`${at}.${key}[${j}] "${lane}" is not a lane key (lanes: ${laneKeys.join(", ")})`);
      });
    }
    hook.command.forEach((arg, j) => {
      const unknown = unknownPlaceholders(arg, HOOK_PLACEHOLDERS);
      if (unknown.length > 0)
        bad.push(`${at}.command[${j}] has unknown placeholders: ${unknown.map((n) => `{${n}}`).join(", ")}`);
      if (hook.match === undefined && usesGroups(arg))
        bad.push(`${at}.command[${j}] uses a regex group placeholder but the hook has no "match"`);
    });
  });
  if (bad.length > 0) throw new ConfigError(bad.join("\n"));
}

function parseUserConfig(text: string | null, label: string): Record<string, unknown> {
  if (text === null) return {};
  const data = parseJson(text, label);
  if (!isPlainObject(data)) throw new ConfigError(`${label}: must be a JSON object`);
  const valid = validate<Record<string, unknown>>(validateConfigSchema, data, label);
  checkLinkRules({ ...DEFAULT_CONFIG, links: (valid.links as Config["links"] | undefined) ?? [] }, label);
  const match = (valid.buckets as { match?: string } | undefined)?.match;
  if (match !== undefined) checkBucketMatch(match, label);
  return valid;
}

/** A theme and, for a local theme, the directory its font files sit in. */
interface LoadedTheme {
  theme: Theme;
  dir: string | null;
}

function builtinTheme(name: string): Theme | undefined {
  if (!Object.hasOwn(BUILTIN_THEMES, name)) return undefined;
  return validate<Theme>(validateThemeSchema, BUILTIN_THEMES[name], `built-in theme "${name}"`);
}

const THEME_NAME = /^[A-Za-z0-9_-]+$/;

/** The named theme: the local file merged over the built-in of that name, or whichever of the two exists. */
async function loadTheme(runtime: Runtime, configDir: string, name: string): Promise<LoadedTheme> {
  const home = runtime.homeDir();
  const dir = `${configDir}/themes`;
  const file = `${dir}/${name}.json`;
  const text = await runtime.readTextFile(file);
  const builtin = builtinTheme(name);
  if (text !== null) {
    const label = tildify(file, home);
    const local = parseJson(text, label);
    const data = builtin === undefined ? local : merge(builtin, local);
    return { theme: validate<Theme>(validateThemeSchema, data, label), dir };
  }
  if (builtin !== undefined) return { theme: builtin, dir: null };
  throw new ConfigError(
    `theme "${name}" not found: no ${tildify(file, home)} and no built-in theme (built-in: ${Object.keys(BUILTIN_THEMES).join(", ")})`,
  );
}

/** Read the theme's local font files, then build its stylesheet against the built-in abacus theme. */
async function compileTheme(
  runtime: Runtime,
  id: string,
  theme: Theme,
  dir: string | null,
  scheme: Config["colorScheme"],
): Promise<ThemeBundle> {
  const fonts = new Map<string, FontFile>();
  if (dir !== null) {
    for (const name of fontFileNames(theme)) {
      const bytes = await runtime.readFile(`${dir}/${name}`);
      if (bytes !== null) fonts.set(name, { bytes, type: fontMime(name) });
    }
  }
  const fallback = builtinTheme("abacus");
  if (fallback === undefined) throw new ConfigError("the built-in abacus theme is missing");
  const { css, warnings } = buildTheme(theme, fallback, scheme, dir === null ? null : new Set(fonts.keys()), id);
  return { css, warnings, fonts };
}

/**
 * Every theme that can be served: the built-ins and the `*.json` files in the themes directory (a local file with a
 * built-in's name overrides that built-in). Loaded and validated up front; stylesheets are compiled on first use and
 * cached per (theme, scheme).
 */
export class ThemeCatalog {
  /** Local themes that failed to load and were left out. Each line is user-facing. */
  readonly warnings: string[] = [];
  readonly #entries = new Map<string, { loaded: LoadedTheme; source: "builtin" | "local" }>();
  readonly #bundles = new Map<string, Promise<ThemeBundle>>();

  private constructor(private readonly runtime: Runtime) {}

  /** `configured` was already loaded by the caller (it must not be skipped, and is not read twice). */
  static async discover(
    runtime: Runtime,
    configDir: string,
    configured: { name: string; loaded: LoadedTheme },
  ): Promise<ThemeCatalog> {
    const catalog = new ThemeCatalog(runtime);
    for (const name of Object.keys(BUILTIN_THEMES)) {
      const theme = builtinTheme(name);
      if (theme) catalog.#entries.set(name, { loaded: { theme, dir: null }, source: "builtin" });
    }
    const home = runtime.homeDir();
    const dir = `${configDir}/themes`;
    const files = (await runtime.listDir(dir)).filter((f) => f.endsWith(".json")).sort();
    for (const file of files) {
      const name = file.slice(0, -".json".length);
      if (name === configured.name || !THEME_NAME.test(name)) continue;
      // A broken override leaves its name out instead of showing the built-in without the changes.
      catalog.#entries.delete(name);
      try {
        catalog.#entries.set(name, { loaded: await loadTheme(runtime, configDir, name), source: "local" });
      } catch (e) {
        if (!(e instanceof ConfigError)) throw e;
        catalog.warnings.push(`skipping theme "${name}" (${tildify(`${dir}/${file}`, home)}):\n${e.message}`);
      }
    }
    const source = configured.loaded.dir === null ? "builtin" : "local";
    catalog.#entries.set(configured.name, { loaded: configured.loaded, source });
    return catalog;
  }

  /** Sorted by name. */
  list(): ThemesResponse["themes"] {
    return [...this.#entries]
      .map(([name, e]) => ({ name, label: e.loaded.theme.name, source: e.source }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  has(name: string): boolean {
    return this.#entries.has(name);
  }

  /** The compiled theme, or null for an unknown name. */
  bundle(name: string, scheme: Config["colorScheme"]): Promise<ThemeBundle> | null {
    const entry = this.#entries.get(name);
    if (!entry) return null;
    const key = `${scheme}:${name}`;
    let p = this.#bundles.get(key);
    if (!p) {
      p = compileTheme(this.runtime, name, entry.loaded.theme, entry.loaded.dir, scheme);
      this.#bundles.set(key, p);
      p.catch(() => this.#bundles.delete(key));
    }
    return p;
  }
}

/**
 * The desktop app starts the server in `/`, not in a project, so a relative beadsDir (the default ".") would point
 * bd at the wrong place. As the app (ABACUS_SIDECAR=1) it must be absolute once `~` is expanded.
 */
function checkAppBeadsDir(raw: unknown, beadsDir: string, label: string): void {
  if (beadsDir.startsWith("/")) return;
  const why = "in the desktop app, which starts in / rather than in your project";
  throw new ConfigError(
    raw === undefined
      ? `${label}: beadsDir is required ${why}. Set it to the directory that holds .beads, e.g. "beadsDir": "~/notes"`
      : `${label}: beadsDir must be an absolute path or start with ~ ${why} (it is ${JSON.stringify(raw)})`,
  );
}

/** The local config file. */
export function configFileFor(runtime: Runtime): string {
  return `${configDirFor(runtime)}/config.json`;
}

/** Load defaults + local config, resolve `~`, and load and validate the selected theme. Throws ConfigError. */
export async function loadConfig(runtime: Runtime): Promise<Loaded> {
  return configFromText(runtime, await runtime.readTextFile(configFileFor(runtime)));
}

/**
 * {@link loadConfig} for config.json text (null: no file) that may not be on disk yet, so a save is checked exactly as
 * startup would check it before it is written. Throws ConfigError.
 */
export async function configFromText(runtime: Runtime, text: string | null): Promise<Loaded> {
  const home = runtime.homeDir();
  const configDir = configDirFor(runtime);
  const file = `${configDir}/config.json`;
  const user = parseUserConfig(text, tildify(file, home));
  const config = merge(DEFAULT_CONFIG, user) as Config;
  config.beadsDir = expandHome(config.beadsDir, home);
  config.theme = canonicalTheme(config.theme);
  if (runtime.env("ABACUS_SIDECAR") === "1") checkAppBeadsDir(user.beadsDir, config.beadsDir, tildify(file, home));
  checkHooks(config, tildify(file, home));
  const { theme, dir } = await loadTheme(runtime, configDir, config.theme);
  const themes = await ThemeCatalog.discover(runtime, configDir, { name: config.theme, loaded: { theme, dir } });
  const themeBundle = await (themes.bundle(config.theme, config.colorScheme) ??
    Promise.reject(new ConfigError("theme missing")));
  return { config, theme, themeBundle, themes, configDir };
}
