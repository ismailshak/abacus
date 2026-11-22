import { describe, expect, test } from "bun:test";
import example from "../config.example.json";
import { BUILTIN_THEMES } from "../src/server/builtin-themes.ts";
import { ConfigError, loadConfig } from "../src/server/config.ts";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import type { Runtime } from "../src/server/runtime.ts";
import type { LinkRule, Theme } from "../src/shared/types.ts";
import { fakeRuntime as baseRuntime } from "./support/fakes.ts";

const HOME = "/home/tester";

function fakeRuntime(files: Record<string, string> = {}, env: Record<string, string> = {}): Runtime {
  return baseRuntime({ env: (n) => env[n], homeDir: () => HOME, readTextFile: async (p) => files[p] ?? null });
}

const CFG = `${HOME}/.config/abacus/config.json`;

async function failure(rt: Runtime): Promise<string> {
  try {
    await loadConfig(rt);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return (e as Error).message;
  }
  throw new Error("expected loadConfig to fail");
}

describe("defaults and merge", () => {
  test("no local config yields the defaults", async () => {
    const { config } = await loadConfig(fakeRuntime());
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  test("local config merges over defaults (objects merge, arrays replace)", async () => {
    const rt = fakeRuntime({
      [CFG]: JSON.stringify({
        me: "sam",
        board: { doneWindowDays: 3 },
        priorities: ["Hot", "Cold"],
        statusNames: { open: "To do" },
      }),
    });
    const { config } = await loadConfig(rt);
    expect(config.me).toBe("sam");
    expect(config.board.doneWindowDays).toBe(3);
    expect(config.board.density).toBe(DEFAULT_CONFIG.board.density);
    expect(config.board.lanes).toEqual(DEFAULT_CONFIG.board.lanes);
    expect(config.priorities).toEqual(["Hot", "Cold"]);
    expect(config.statusNames.open).toBe("To do");
    expect(config.statusNames.closed).toBe(DEFAULT_CONFIG.statusNames.closed);
  });

  test("buckets.names is replaced, not merged", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ buckets: { names: { "b-x": "X" } } }) });
    const { config } = await loadConfig(rt);
    expect(config.buckets.names).toEqual({ "b-x": "X" });
    expect(config.buckets.prefix).toBe(DEFAULT_CONFIG.buckets.prefix);
  });

  test("buckets.from id with a match loads", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ buckets: { from: "id", match: "^([a-z]+)-" } }) });
    const { config } = await loadConfig(rt);
    expect(config.buckets).toMatchObject({ from: "id", match: "^([a-z]+)-" });
  });

  test("an invalid buckets.match fails and names buckets.match", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ buckets: { from: "id", match: "([" } }) });
    expect(await failure(rt)).toContain("buckets.match");
  });

  test("a buckets.match with no capture group fails and names buckets.match", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ buckets: { from: "id", match: "^.+-[^-]+$" } }) });
    const msg = await failure(rt);
    expect(msg).toContain("buckets.match");
    expect(msg).toContain("capture group");
  });

  test("buckets.from rejects other values", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ buckets: { from: "title" } }) });
    expect(await failure(rt)).toContain("from");
  });

  test("digest is off by default and takes at, workdaysOnly and overdue", async () => {
    expect((await loadConfig(fakeRuntime())).config.digest).toBeUndefined();
    const digest = { at: "16:30", workdaysOnly: true, overdue: false };
    const { config } = await loadConfig(fakeRuntime({ [CFG]: JSON.stringify({ digest }) }));
    expect(config.digest).toEqual(digest);
  });

  test("digest needs at, as a 24-hour HH:MM time", async () => {
    expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ digest: { workdaysOnly: true } }) }))).toContain(
      "digest.at is required",
    );
    expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ digest: { at: "4:30pm" } }) }))).toContain(
      'digest.at must be a 24-hour time "HH:MM", e.g. "16:30" (it is "4:30pm")',
    );
    expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ digest: { at: "24:00" } }) }))).toContain("digest.at");
  });
});

describe("config dir and ~", () => {
  test("ABACUS_CONFIG overrides the directory", async () => {
    const rt = fakeRuntime(
      { "/elsewhere/config.json": JSON.stringify({ me: "alt" }), [CFG]: JSON.stringify({ me: "home" }) },
      { ABACUS_CONFIG: "/elsewhere" },
    );
    const { config, configDir } = await loadConfig(rt);
    expect(config.me).toBe("alt");
    expect(configDir).toBe("/elsewhere");
  });

  test("~ in ABACUS_CONFIG and beadsDir is expanded", async () => {
    const rt = fakeRuntime(
      { [`${HOME}/cfg/config.json`]: JSON.stringify({ beadsDir: "~/knowledge" }) },
      { ABACUS_CONFIG: "~/cfg" },
    );
    const { config, configDir } = await loadConfig(rt);
    expect(configDir).toBe(`${HOME}/cfg`);
    expect(config.beadsDir).toBe(`${HOME}/knowledge`);
  });

  describe("as the desktop app (ABACUS_SIDECAR=1), beadsDir must be absolute", () => {
    const app = { ABACUS_SIDECAR: "1" };

    test("an absolute or ~ beadsDir is fine", async () => {
      for (const beadsDir of ["/data/notes", "~/notes"]) {
        const { config } = await loadConfig(fakeRuntime({ [CFG]: JSON.stringify({ beadsDir }) }, app));
        expect(config.beadsDir.startsWith("/")).toBe(true);
      }
    });

    test("no beadsDir (no config file at all) names the file and asks for one", async () => {
      expect(await failure(fakeRuntime({}, app))).toBe(
        "~/.config/abacus/config.json: beadsDir is required in the desktop app, which starts in / rather than in " +
          'your project. Set it to the directory that holds .beads, e.g. "beadsDir": "~/notes"',
      );
    });

    test("a relative beadsDir is refused, quoting it", async () => {
      expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ beadsDir: "notes" }) }, app))).toBe(
        "~/.config/abacus/config.json: beadsDir must be an absolute path or start with ~ in the desktop app, " +
          'which starts in / rather than in your project (it is "notes")',
      );
    });

    test("outside the app the default . still loads", async () => {
      expect((await loadConfig(fakeRuntime())).config.beadsDir).toBe(".");
    });
  });
});

describe("validation errors name the file and key", () => {
  test("malformed JSON", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: "{ nope" }));
    expect(msg).toContain("~/.config/abacus/config.json: invalid JSON");
  });

  test("not an object", async () => {
    expect(await failure(fakeRuntime({ [CFG]: "[]" }))).toBe("~/.config/abacus/config.json: must be a JSON object");
  });

  test("integer minimum", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ board: { doneWindowDays: -1 } }) }));
    expect(msg).toBe("~/.config/abacus/config.json: board.doneWindowDays must be an integer >= 0");
  });

  test("wrong type", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ board: { showEpicTags: "yes" } }) }));
    expect(msg).toContain("board.showEpicTags must be a boolean");
  });

  test("retired key names its replacement", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ board: { showEpics: false } }) }));
    expect(msg).toContain("board.showEpics was replaced by board.showEpicCards");
  });

  test("non-integer port", async () => {
    expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ port: 1.5 }) }))).toContain("port must be an integer");
  });

  test("enum", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ colorScheme: "blue" }) }));
    expect(msg).toContain("colorScheme must be one of: system, light, dark");
  });

  test("unknown key, top level and nested", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ bogus: 1, board: { nope: true } }) }));
    expect(msg).toContain("bogus is not a known key");
    expect(msg).toContain("board.nope is not a known key");
  });

  test("missing required key inside an array item", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ links: [{ from: "id", url: "x" }] }) }));
    expect(msg).toContain("links[0].match is required");
  });

  test("invalid link regex", async () => {
    const msg = await failure(
      fakeRuntime({ [CFG]: JSON.stringify({ links: [{ from: "id", match: "(", url: "x" }] }) }),
    );
    expect(msg).toContain("links[0].match is not a valid regular expression");
  });

  test("metadata link rules: from metadata.<key> and card are accepted", async () => {
    const rule: LinkRule = {
      from: "metadata.refs",
      match: "^x",
      url: "{0}",
      card: { icon: "pull-request", name: "Ref" },
    };
    const { config } = await loadConfig(fakeRuntime({ [CFG]: JSON.stringify({ links: [rule] }) }));
    expect(config.links).toEqual([rule]);
  });

  test("metadata link rules: bad from, unknown icon, card off a metadata rule", async () => {
    const at = (rule: Record<string, unknown>) => failure(fakeRuntime({ [CFG]: JSON.stringify({ links: [rule] }) }));
    expect(await at({ from: "metadata.", match: "^x", url: "u" })).toContain("links[0].from");
    expect(await at({ from: "notes", match: "^x", url: "u" })).toContain("links[0].from");
    expect(await at({ from: "metadata.refs", match: "^x", url: "u", card: { icon: "rocket" } })).toContain(
      "links[0].card.icon",
    );
    expect(await at({ from: "external_ref", match: "^x", url: "u", card: {} })).toContain(
      "links[0].card only applies to metadata.<key> rules",
    );
  });

  test("hooks do not accept metadata.<key>", async () => {
    const hooks = [{ event: "status-change", from: "metadata.refs", command: ["x"] }];
    expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ hooks }) }))).toContain("hooks[0].from");
  });

  test("a retired links[].reminders key points at hooks", async () => {
    const link = { from: "id", match: "^x", url: "u", reminders: { done: { status: "Done" } } };
    expect(await failure(fakeRuntime({ [CFG]: JSON.stringify({ links: [{ ...link, url: "u" }, link] }) }))).toContain(
      "links[1].reminders was replaced by hooks (see docs/config.md)",
    );
  });

  const hookCfg = (hook: Record<string, unknown>) =>
    JSON.stringify({ hooks: [{ event: "status-change", command: ["x"], ...hook }] });

  test("hooks: accepted, with lane keys from the merged lanes", async () => {
    const hook = {
      name: "Sync",
      match: "^x-(\\d+)$",
      toLane: ["done"],
      command: ["~/bin/sync", "{1}", "{laneName}"],
      timeoutMs: 5,
    };
    const { config } = await loadConfig(fakeRuntime({ [CFG]: hookCfg(hook) }));
    expect(config.hooks).toEqual([{ event: "status-change", ...hook }]);
    const custom = JSON.stringify({
      board: { lanes: [{ key: "shipped", name: "S", statuses: ["closed"], write: "closed", sort: "recent" }] },
      hooks: [{ event: "status-change", toLane: ["shipped"], command: ["x"] }],
    });
    expect((await loadConfig(fakeRuntime({ [CFG]: custom }))).config.hooks).toHaveLength(1);
  });

  test("hooks: schema shape errors name the key", async () => {
    const msg = (hook: Record<string, unknown>) => failure(fakeRuntime({ [CFG]: hookCfg(hook) }));
    expect(await msg({ command: [] })).toContain("hooks[0].command");
    expect(await msg({ event: "nope" })).toContain("hooks[0].event must be one of: status-change");
    expect(await msg({ timeoutMs: 0 })).toContain("hooks[0].timeoutMs must be an integer >= 1");
    expect(await msg({ bogus: 1 })).toContain("hooks[0].bogus is not a known key");
    const noCommand = JSON.stringify({ hooks: [{ event: "status-change" }] });
    expect(await failure(fakeRuntime({ [CFG]: noCommand }))).toContain("hooks[0].command is required");
  });

  test("hooks: bad lane key", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: hookCfg({ toLane: ["review", "revew"] }) }));
    expect(msg).toContain('hooks[0].toLane[1] "revew" is not a lane key');
    expect(await failure(fakeRuntime({ [CFG]: hookCfg({ fromLane: ["nope"] }) }))).toContain("hooks[0].fromLane[0]");
  });

  test("hooks: unknown placeholder", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: hookCfg({ command: ["x", "{lable} {id} {laneName}"] }) }));
    expect(msg).toContain("hooks[0].command[1] has unknown placeholders: {lable}");
  });

  test("hooks: group placeholder needs a match", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: hookCfg({ command: ["x", "{1:upper}"] }) }));
    expect(msg).toContain('hooks[0].command[1] uses a regex group placeholder but the hook has no "match"');
  });

  test("hooks: match must be a valid regex", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: hookCfg({ match: "(" }) }));
    expect(msg).toContain("hooks[0].match is not a valid regular expression");
  });

  test("theme file with a bad token type names the theme file", async () => {
    const rt = fakeRuntime({
      [CFG]: JSON.stringify({ theme: "mine" }),
      [`${HOME}/.config/abacus/themes/mine.json`]: JSON.stringify({
        name: "Mine",
        palette: {},
        tokens: { surface: 1 },
      }),
    });
    expect(await failure(rt)).toContain("~/.config/abacus/themes/mine.json: tokens.surface must be a string");
  });
});

describe("theme lookup", () => {
  const userTheme = { name: "Mine", palette: {}, tokens: { surface: "#fff" } };

  test("user theme directory wins over a built-in of the same name", async () => {
    const rt = fakeRuntime({
      [`${HOME}/.config/abacus/themes/${DEFAULT_CONFIG.theme}.json`]: JSON.stringify(userTheme),
    });
    expect((await loadConfig(rt)).theme.name).toBe("Mine");
  });

  describe("a local theme with a built-in's name", () => {
    const builtin = BUILTIN_THEMES["iceberg"] as Theme;
    const override = (local: unknown) =>
      fakeRuntime({
        [CFG]: JSON.stringify({ theme: "iceberg" }),
        [`${HOME}/.config/abacus/themes/iceberg.json`]: JSON.stringify(local),
      });

    test("keeps the built-in's values for everything it does not set", async () => {
      const { theme, themeBundle } = await loadConfig(override({ tokens: { accent: "#ff0000" } }));
      expect(theme).toEqual({ ...builtin, tokens: { ...builtin.tokens, accent: "#ff0000" } });
      expect(themeBundle.warnings).toEqual([]);
    });

    test("can reference the built-in's palette", async () => {
      const entry = Object.keys(builtin.palette)[0]!;
      const { themeBundle } = await loadConfig(override({ tokens: { accent: `$${entry}` } }));
      expect(themeBundle.css).toContain(`--accent: ${builtin.palette[entry]};`);
      expect(themeBundle.warnings).toEqual([]);
    });

    test("merges palette and dark entries over the built-in's", async () => {
      const { theme } = await loadConfig(override({ palette: { mine: "#123456" }, dark: { accent: "$mine" } }));
      expect(theme.palette).toEqual({ ...builtin.palette, mine: "#123456" });
      expect(theme.dark).toEqual({ ...builtin.dark, accent: "$mine" });
    });

    test("replaces the built-in's fonts", async () => {
      const fonts = ["https://example.com/fonts.css"];
      expect((await loadConfig(override({ fonts }))).theme.fonts).toEqual(fonts);
    });

    test("is validated after the merge", async () => {
      expect(await failure(override({ tokens: { surface: 1 } }))).toContain("tokens.surface must be a string");
      expect(await failure(override([]))).toContain("must be an object");
    });
  });

  test("a local theme with a new name needs a name, palette and tokens", async () => {
    const rt = fakeRuntime({
      [CFG]: JSON.stringify({ theme: "mine" }),
      [`${HOME}/.config/abacus/themes/mine.json`]: "{}",
    });
    const msg = await failure(rt);
    for (const key of ["name", "palette", "tokens"]) expect(msg).toContain(`${key} is required`);
  });

  test("a local theme named after an Object property loads as a new theme", async () => {
    const rt = fakeRuntime({
      [CFG]: JSON.stringify({ theme: "constructor" }),
      [`${HOME}/.config/abacus/themes/constructor.json`]: JSON.stringify(userTheme),
    });
    expect((await loadConfig(rt)).theme).toEqual(userTheme);
  });

  test('"theme": "default" is an alias for abacus, even with a local default.json', async () => {
    const rt = fakeRuntime({
      [`${HOME}/.config/abacus/config.json`]: JSON.stringify({ theme: "default" }),
      [`${HOME}/.config/abacus/themes/default.json`]: JSON.stringify(userTheme),
    });
    const loaded = await loadConfig(rt);
    expect(loaded.config.theme).toBe(DEFAULT_CONFIG.theme);
    expect(loaded.theme.name).not.toBe("Mine");
  });

  test("themes are read from the overridden config dir", async () => {
    const rt = fakeRuntime(
      { "/x/config.json": JSON.stringify({ theme: "mine" }), "/x/themes/mine.json": JSON.stringify(userTheme) },
      { ABACUS_CONFIG: "/x" },
    );
    expect((await loadConfig(rt)).theme.name).toBe("Mine");
  });

  test("unknown theme is a clear error", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ theme: "nope" }) }));
    expect(msg).toContain('theme "nope" not found');
    expect(msg).toContain("~/.config/abacus/themes/nope.json");
  });

  test("theme names cannot traverse directories", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ theme: "../evil" }) }));
    expect(msg).toContain("theme");
  });
});

describe("attention config", () => {
  test("a local override merges key by key", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ attention: { dueSoonDays: 3 } }) });
    expect((await loadConfig(rt)).config.attention).toEqual({ ...DEFAULT_CONFIG.attention, dueSoonDays: 3 });
  });

  test("rejects a threshold below its minimum", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ attention: { staleOpenDays: 0 } }) });
    await expect(loadConfig(rt)).rejects.toThrow("attention.staleOpenDays must be an integer >= 1");
  });
});

describe("data lint: config.example.json", () => {
  test("loads without error", async () => {
    await loadConfig(fakeRuntime({ [CFG]: JSON.stringify(example) }));
  });
});
