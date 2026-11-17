import { describe, expect, test } from "bun:test";
import example from "../config.example.json";
import { ConfigError, expandHome, loadConfig } from "../src/server/config.ts";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import type { Runtime } from "../src/server/runtime.ts";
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
  test("no local config yields defaults and the default theme", async () => {
    const { config, theme } = await loadConfig(fakeRuntime());
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(theme.name).toBe("Default");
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
    expect(config.board.density).toBe("comfortable");
    expect(config.board.lanes).toEqual(DEFAULT_CONFIG.board.lanes);
    expect(config.priorities).toEqual(["Hot", "Cold"]);
    expect(config.statusNames.open).toBe("To do");
    expect(config.statusNames.closed).toBe("Closed");
  });

  test("buckets.names is replaced, not merged", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify({ buckets: { names: { "b-x": "X" } } }) });
    const { config } = await loadConfig(rt);
    expect(config.buckets.names).toEqual({ "b-x": "X" });
    expect(config.buckets.prefix).toBe("b-");
  });

  test("config.example.json is valid", async () => {
    const rt = fakeRuntime({ [CFG]: JSON.stringify(example) });
    await loadConfig(rt);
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

  test("expandHome only touches a leading ~", () => {
    expect(expandHome("~", HOME)).toBe(HOME);
    expect(expandHome("a/~/b", HOME)).toBe("a/~/b");
    expect(expandHome("~other/x", HOME)).toBe("~other/x");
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

  test("reminders: accepted, with lane keys from the merged lanes", async () => {
    const link = {
      from: "id",
      match: "^x",
      url: "u",
      reminders: { done: { status: "Done", text: "{label} {1:upper}" } },
    };
    const { config } = await loadConfig(fakeRuntime({ [CFG]: JSON.stringify({ links: [link] }) }));
    expect(config.links[0]?.reminders?.done?.status).toBe("Done");
  });

  test("reminders: missing status, unknown key and bad lane key name the key", async () => {
    const rule = (reminders: unknown) => JSON.stringify({ links: [{ from: "id", match: "^x", url: "u", reminders }] });
    expect(await failure(fakeRuntime({ [CFG]: rule({ done: { text: "t" } }) }))).toContain(
      "links[0].reminders.done.status is required",
    );
    expect(await failure(fakeRuntime({ [CFG]: rule({ done: { status: "Done", bogus: 1 } }) }))).toContain(
      "links[0].reminders.done.bogus is not a known key",
    );
    const lane = await failure(fakeRuntime({ [CFG]: rule({ shipped: { status: "Done" } }) }));
    expect(lane).toContain("links[0].reminders.shipped is not a lane key (lanes: backlog, progress, review, done)");
  });

  test("reminders: unknown placeholder in text", async () => {
    const link = {
      from: "id",
      match: "^x",
      url: "u",
      reminders: { done: { status: "Done", text: "{lable} {status}" } },
    };
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ links: [link] }) }));
    expect(msg).toContain("links[0].reminders.done.text has unknown placeholders: {lable}");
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
    const rt = fakeRuntime({ [`${HOME}/.config/abacus/themes/default.json`]: JSON.stringify(userTheme) });
    expect((await loadConfig(rt)).theme.name).toBe("Mine");
  });

  test("falls back to built-in themes", async () => {
    expect((await loadConfig(fakeRuntime())).theme.name).toBe("Default");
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
    expect(msg).toContain("built-in: default");
  });

  test("theme names cannot traverse directories", async () => {
    const msg = await failure(fakeRuntime({ [CFG]: JSON.stringify({ theme: "../evil" }) }));
    expect(msg).toContain("theme");
  });
});
