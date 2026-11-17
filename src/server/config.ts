import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import configSchema from "../../schemas/config.schema.json";
import themeSchema from "../../schemas/theme.schema.json";
import type { Config, Theme } from "../shared/types.ts";
import { BUILTIN_THEMES } from "./builtin-themes.ts";
import { DEFAULT_CONFIG } from "./defaults.ts";
import type { Runtime } from "./runtime.ts";

/** A problem with local config or a theme. The message is user-facing. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

export interface Loaded {
  config: Config;
  theme: Theme;
  configDir: string;
}

const ajv = new Ajv({ allErrors: true, verbose: true });
const validateConfigSchema = ajv.compile(configSchema);
const validateThemeSchema = ajv.compile(themeSchema);

/** Keys (dotted) whose objects are replaced rather than merged by local config. */
const REPLACE_PATHS = new Set(["buckets.names"]);

export function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  if (path.startsWith("~/")) return `${home}${path.slice(1)}`;
  return path;
}

function tildify(path: string, home: string): string {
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
    case "additionalProperties":
      return `${join(keyPath(err.instancePath), String(err.params.additionalProperty))} is not a known key`;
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

function checkLinkRegexes(config: Config, label: string): void {
  const bad: string[] = [];
  config.links.forEach((rule, i) => {
    try {
      new RegExp(rule.match);
    } catch (e) {
      bad.push(
        `${label}: links[${i}].match is not a valid regular expression (${e instanceof Error ? e.message : String(e)})`,
      );
    }
  });
  if (bad.length > 0) throw new ConfigError(bad.join("\n"));
}

async function loadUserConfig(runtime: Runtime, file: string, label: string): Promise<Record<string, unknown>> {
  const text = await runtime.readTextFile(file);
  if (text === null) return {};
  const data = parseJson(text, label);
  if (!isPlainObject(data)) throw new ConfigError(`${label}: must be a JSON object`);
  const valid = validate<Record<string, unknown>>(validateConfigSchema, data, label);
  checkLinkRegexes({ ...DEFAULT_CONFIG, links: (valid.links as Config["links"] | undefined) ?? [] }, label);
  return valid;
}

async function loadTheme(runtime: Runtime, configDir: string, name: string): Promise<Theme> {
  const home = runtime.homeDir();
  const file = `${configDir}/themes/${name}.json`;
  const text = await runtime.readTextFile(file);
  if (text !== null) {
    const label = tildify(file, home);
    return validate<Theme>(validateThemeSchema, parseJson(text, label), label);
  }
  const builtin = BUILTIN_THEMES[name];
  if (builtin !== undefined) return validate<Theme>(validateThemeSchema, builtin, `built-in theme "${name}"`);
  throw new ConfigError(
    `theme "${name}" not found: no ${tildify(file, home)} and no built-in theme (built-in: ${Object.keys(BUILTIN_THEMES).join(", ")})`,
  );
}

/** Load defaults + local config, resolve `~`, and load and validate the selected theme. Throws ConfigError. */
export async function loadConfig(runtime: Runtime): Promise<Loaded> {
  const home = runtime.homeDir();
  const configDir = configDirFor(runtime);
  const file = `${configDir}/config.json`;
  const user = await loadUserConfig(runtime, file, tildify(file, home));
  const config = merge(DEFAULT_CONFIG, user) as Config;
  config.beadsDir = expandHome(config.beadsDir, home);
  const theme = await loadTheme(runtime, configDir, config.theme);
  return { config, theme, configDir };
}
