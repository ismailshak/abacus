import { afterEach, describe, expect, test } from "bun:test";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server/app.ts";
import { BeadStore } from "../src/server/beads/store.ts";
import { ConfigError, loadConfig } from "../src/server/config.ts";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import { collectDigest, testDigestMessage, type DigestMessage } from "../src/server/digest.ts";
import { bunRuntime } from "../src/server/main.ts";
import { applySettings, parseSettingsUpdate } from "../src/server/settings.ts";
import type { Config, DigestTestResponse, ServerEvent, SettingsResponse } from "../src/shared/types.ts";
import { bead, FakeBackend, LABEL_BUCKETS } from "./support/fakes.ts";

/** Shaped like a real, Prettier-formatted config.json: inline arrays, a one-line digest, lanes, links and hooks. */
const D = DEFAULT_CONFIG;
/** A value that differs from `v`, so a save of it is a real change whatever the defaults are. */
const other = <T extends string>(v: string, a: T, b: T): T => (v === a ? b : a);
/** A non-default value for each setting the tests change, so no test depends on what the default is. */
const SCHEME = other(D.colorScheme, "dark", "light");
const DENSITY = other(D.board.density, "compact", "comfortable");
const DUE_SOON = D.attention.dueSoonDays + 2;
const PRIORITIES = ["P zero", "P one", "P two", "P three", "P four"];

const FIXTURE = `{
  "$schema": "../schemas/config.schema.json",
  "beadsDir": "~/notes",
  "theme": "${D.theme}",
  "colorScheme": "system",
  "me": "Sam",
  "allowOthersBeadStatusChanges": ${!D.allowOthersBeadStatusChanges},
  "board": {
    "density": "${D.board.density}",
    "doneWindowDays": ${D.board.doneWindowDays},
    "showDeferred": false,
    "lanes": [
      {
        "key": "backlog",
        "name": "Backlog",
        "statuses": ["open", "deferred", "blocked"],
        "write": "open",
        "sort": "priority"
      },
      {
        "key": "progress",
        "name": "In Progress",
        "statuses": ["in_progress"],
        "write": "in_progress",
        "sort": "started"
      },
      {
        "key": "review",
        "name": "Review",
        "statuses": ["review"],
        "write": "review",
        "sort": "priority"
      },
      {
        "key": "done",
        "name": "Done",
        "statuses": ["closed"],
        "write": "closed",
        "sort": "recent"
      }
    ]
  },
  "digest": { "at": "08:00" },
  "statusNames": {
    "open": "Mine open",
    "in_progress": "Mine doing"
  },
  "priorities": [
    "P zero",
    "P one",
    "P two",
    "P three",
    "P four"
  ],
  "buckets": {
    "prefix": "b-",
    "names": {
      "b-work": "Work",
      "b-side": "Side projects",
      "b-admin": "Admin"
    }
  },
  "links": [
    {
      "from": "external_ref",
      "match": "^(https?://\\\\S+)$",
      "url": "{1}",
      "label": "Link"
    },
    {
      "from": "metadata.prs",
      "match": "^https://github\\\\.com/[^/]+/([^/]+)/pull/(\\\\d+)$",
      "url": "{0}",
      "label": "{1}#{2}",
      "card": { "icon": "pull-request", "name": "PR" }
    }
  ],
  "hooks": [
    {
      "name": "Tracker status",
      "event": "status-change",
      "from": "external_ref",
      "match": "^tracker-([A-Za-z]+-\\\\d+)$",
      "toLane": ["backlog", "progress", "review", "done"],
      "command": ["~/bin/tracker-status", "{1:upper}", "{lane}"],
      "timeoutMs": 60000
    }
  ]
}
`;

/** The text of `key`'s value in the fixture, from its key to the end of its block. */
function block(text: string, key: string, end: string): string {
  const start = text.indexOf(`"${key}": `);
  return text.slice(start, text.indexOf(end, start) + end.length);
}

const LANES = block(FIXTURE, "lanes", "\n    ]");
const LINKS = block(FIXTURE, "links", "\n  ]");
const HOOKS = block(FIXTURE, "hooks", "\n  ]");

function running(text: string): Config {
  const user = JSON.parse(text) as Partial<Config>;
  return {
    ...DEFAULT_CONFIG,
    ...user,
    theme: DEFAULT_CONFIG.theme,
    board: { ...DEFAULT_CONFIG.board, ...user.board },
    attention: { ...DEFAULT_CONFIG.attention, ...user.attention },
    statusNames: { ...DEFAULT_CONFIG.statusNames, ...user.statusNames },
    buckets: { ...DEFAULT_CONFIG.buckets, ...user.buckets },
  } as Config;
}

const apply = (update: Parameters<typeof applySettings>[2], text = FIXTURE) =>
  applySettings(text, running(text), update) ?? text;

describe("applySettings", () => {
  test("changes a value in place and leaves every other byte alone", () => {
    const density = other(D.board.density, "compact", "comfortable");
    const out = apply({ board: { density } });
    expect(out).toBe(FIXTURE.replace(`"density": "${D.board.density}"`, `"density": "${density}"`));
  });

  test("hooks, links and lanes keep their exact text through a save of everything else", () => {
    const out = apply({
      theme: "mine",
      colorScheme: SCHEME,
      me: "Alex",
      allowOthersBeadStatusChanges: D.allowOthersBeadStatusChanges,
      board: {
        density: DENSITY,
        doneWindowDays: D.board.doneWindowDays + 7,
        showDeferred: !D.board.showDeferred,
        showBuckets: !D.board.showBuckets,
      },
      attention: { dueSoonDays: DUE_SOON, dockBadge: !D.attention.dockBadge },
      digest: { at: "09:30", workdaysOnly: false },
      statusNames: { review: "Waiting on review" },
      priorities: ["Now", "Soon", "Later"],
      buckets: { names: { "b-work": "Day job", "b-home": "Home" } },
    });
    expect(out).toContain(LANES);
    expect(out).toContain(LINKS);
    expect(out).toContain(HOOKS);
    const saved = JSON.parse(out) as Record<string, unknown>;
    expect(saved).toMatchObject({
      theme: "mine",
      colorScheme: SCHEME,
      me: "Alex",
      board: {
        density: DENSITY,
        doneWindowDays: D.board.doneWindowDays + 7,
        showDeferred: !D.board.showDeferred,
        showBuckets: !D.board.showBuckets,
      },
      attention: { dueSoonDays: DUE_SOON, dockBadge: !D.attention.dockBadge },
      digest: { at: "09:30", workdaysOnly: false },
      statusNames: { open: "Mine open", in_progress: "Mine doing", review: "Waiting on review" },
      priorities: ["Now", "Soon", "Later"],
      buckets: { prefix: "b-", names: { "b-work": "Day job", "b-home": "Home" } },
    });
    // The default value is removed rather than written.
    expect("allowOthersBeadStatusChanges" in saved).toBe(false);
  });

  test("a new key goes where the schema lists it, formatted like its neighbours", () => {
    const out = apply({ attention: { dueSoonDays: DUE_SOON } });
    expect(out).toContain(
      `    ]\n  },\n  "attention": { "dueSoonDays": ${DUE_SOON} },\n  "digest": { "at": "08:00" },`,
    );
    const digest = apply({ digest: { overdue: false } });
    expect(digest).toContain(`"digest": { "at": "08:00", "overdue": false },`);
  });

  test("a setting put back to its default is removed, not written", () => {
    const out = apply({
      board: { doneWindowDays: D.board.doneWindowDays, density: other(D.board.density, "compact", "comfortable") },
      statusNames: { open: null },
    });
    // doneWindowDays is unchanged (its value is in effect), so it stays; a null removes.
    expect(out).toContain(`"doneWindowDays": ${D.board.doneWindowDays}`);
    expect(out).toContain('"statusNames": {\n    "in_progress": "Mine doing"\n  },');
    // An unchanged list leaves the file alone; only a null (reset) removes it.
    expect(apply({ priorities: [...PRIORITIES] })).toBe(FIXTURE);
    const reset = apply({ priorities: null, me: "", digest: null });
    expect(reset).not.toContain('"priorities"');
    expect(reset).not.toContain('"me"');
    expect(reset).not.toContain('"digest"');
    expect(reset).toContain(LANES);
    expect(() => JSON.parse(reset) as unknown).not.toThrow();
  });

  test("an object emptied by a reset goes too", () => {
    const text = `{\n  "attention": { "dueSoonDays": 3 },\n  "hooks": []\n}\n`;
    expect(apply({ attention: { dueSoonDays: null } }, text)).toBe(`{\n  "hooks": []\n}\n`);
    const first = `{\n  "me": "Sam",\n  "hooks": []\n}\n`;
    expect(apply({ me: null }, first)).toBe(`{\n  "hooks": []\n}\n`);
  });

  test("bucket names change entry by entry, and back to the defaults removes the map", () => {
    const out = apply({ buckets: { names: { "b-work": "Work", "b-side": "Side", "b-new": "New" } } });
    expect(out).toContain(`"names": {\n      "b-work": "Work",\n      "b-side": "Side",\n      "b-new": "New"\n    }`);
    const reset = apply({ buckets: { names: { ...D.buckets.names } } });
    expect(reset).toContain(`"buckets": {\n    "prefix": "b-"\n  },`);
  });

  test("a theme written in the file stays until the theme changes, and choosing the default removes it", () => {
    expect(apply({ theme: D.theme, me: "Alex" })).toContain(`"theme": "${D.theme}"`);
    // The default theme: choosing it explicitly when something else is in effect removes the key.
    const elsewhere = FIXTURE.replace(`"theme": "${D.theme}"`, '"theme": "mine"');
    expect(applySettings(elsewhere, { ...running(elsewhere), theme: "mine" }, { theme: D.theme })).not.toContain(
      '"theme"',
    );
  });

  test("a typical save (digest time, one bucket renamed) changes just those two values", () => {
    const out = apply({
      digest: { at: "09:00" },
      buckets: { names: { "b-work": "Work", "b-side": "Side", "b-admin": "Admin" } },
    });
    expect(out).toBe(
      FIXTURE.replace('"digest": { "at": "08:00" }', '"digest": { "at": "09:00" }').replace(
        '"b-side": "Side projects"',
        '"b-side": "Side"',
      ),
    );
  });

  test("priorities change element by element, keeping the list's layout", () => {
    const list = [...PRIORITIES];
    const at = (i: number, v: string) => list.map((p, j) => (j === i ? v : p));
    expect(apply({ priorities: at(2, "Ship it") })).toBe(FIXTURE.replace('"P two"', '"Ship it"'));
    expect(apply({ priorities: [...list, "Never"] })).toBe(FIXTURE.replace('"P four"\n', '"P four",\n    "Never"\n'));
    expect(apply({ priorities: list.slice(0, 4) })).toBe(FIXTURE.replace('"P three",\n    "P four"', '"P three"'));
    const inline = `{\n  "priorities": ["A", "B", "C"]\n}`;
    expect(apply({ priorities: ["A", "Bee", "C", "D"] }, inline)).toBe(`{\n  "priorities": ["A", "Bee", "C", "D"]\n}`);
    expect(apply({ priorities: ["A", "C"] }, inline)).toBe(`{\n  "priorities": ["A", "C"]\n}`);
  });

  test("a tab-indented file keeps its tabs, and no trailing newline stays none", () => {
    const text = `{\n\t"board": {\n\t\t"density": "compact"\n\t},\n\t"me": "Sam"\n}`;
    const days = D.board.doneWindowDays + 2;
    expect(apply({ board: { doneWindowDays: days } }, text)).toBe(
      `{\n\t"board": {\n\t\t"density": "compact",\n\t\t"doneWindowDays": ${days}\n\t},\n\t"me": "Sam"\n}`,
    );
    expect(apply({ me: "Alex" }, text)).toBe(text.replace('"Sam"', '"Alex"'));
  });

  test("nothing changed: null", () => {
    expect(applySettings(FIXTURE, running(FIXTURE), { board: { density: D.board.density } })).toBeNull();
  });

  test("no file yet: starts one with just the changes", () => {
    expect(
      applySettings(null, DEFAULT_CONFIG, {
        digest: { at: "07:15" },
        board: { doneWindowDays: D.board.doneWindowDays + 1 },
      }),
    ).toBe(`{\n  "board": { "doneWindowDays": ${D.board.doneWindowDays + 1} },\n  "digest": { "at": "07:15" }\n}\n`);
  });

  test("a value too long for one line is expanded", () => {
    const out = apply({
      priorities: ["A long first priority name", "A long second priority", "A long third one", "Last"],
    });
    expect(out).toContain(
      `"priorities": [\n    "A long first priority name",\n    "A long second priority",\n    "A long third one",\n    "Last"\n  ],`,
    );
  });
});

describe("parseSettingsUpdate", () => {
  test("refuses settings the modal doesn't own", () => {
    expect(() => parseSettingsUpdate({ hooks: [] })).toThrow("hooks can't be changed here");
    expect(() => parseSettingsUpdate({ board: { lanes: [] } })).toThrow("board.lanes can't be changed here");
    expect(() => parseSettingsUpdate({ buckets: { prefix: "x-" } })).toThrow("buckets.prefix");
    expect(() => parseSettingsUpdate("nope")).toThrow(ConfigError);
    expect(parseSettingsUpdate({ digest: null, theme: "mine" })).toEqual({ digest: null, theme: "mine" });
  });
});

// ── Through the app, on real files ──────────────────────────────────────────

let dirs: string[] = [];
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "abacus-settings-"));
  dirs.push(dir);
  return dir;
}

async function setup(
  configDir: string,
  opts: { notify?: (m: DigestMessage) => void; state?: string; openConfig?: () => Promise<string | null> } = {},
) {
  const home = scratch();
  const env: Record<string, string> = { ABACUS_CONFIG: configDir, XDG_STATE_HOME: opts.state ?? join(home, "state") };
  const runtime = { ...bunRuntime(), env: (name: string) => env[name], homeDir: () => home };
  const loaded = await loadConfig(runtime);
  const backend = new FakeBackend([bead("t-1", { title: "Ship it", due_at: "2000-01-01T00:00:00Z" })]);
  const store = new BeadStore({ backend, buckets: LABEL_BUCKETS, waitingPrefix: "waiting:", me: "" });
  const events: ServerEvent[] = [];
  store.subscribe((e) => events.push(e));
  const saved: [Config, Config][] = [];
  const app = createApp({
    runtime,
    loaded,
    store,
    notify: opts.notify,
    openConfig: opts.openConfig,
    onSettingsSaved: (before, after) => (saved.push([before, after]), []),
  });
  return { app, loaded, events, saved, store };
}

const put = (body: unknown) => ({
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

describe("PUT /api/config", () => {
  test("saves, applies live and tells every client", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    mkdirSync(join(dir, "themes"));
    writeFileSync(
      join(dir, "themes", "mine.json"),
      JSON.stringify({ name: "Mine", palette: {}, tokens: { surface: "#123456" } }),
    );
    const { app, loaded, events, saved } = await setup(dir);
    const res = await app.request("/api/config", put({ theme: "mine", me: "Alex", board: { density: "compact" } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as SettingsResponse;
    expect(body.restart).toEqual([]);
    expect(body.config).toMatchObject({ theme: "mine", me: "Alex", board: { density: "compact" } });
    const text = readFileSync(join(dir, "config.json"), "utf8");
    expect(text).toContain(LANES);
    expect(text).toContain(LINKS);
    expect(text).toContain(HOOKS);
    expect(loaded.config.theme).toBe("mine");
    expect(saved).toHaveLength(1);
    expect(events.some((e) => e.type === "config" && e.config.me === "Alex")).toBe(true);
    const themes = (await (await app.request("/api/themes")).json()) as { defaultTheme: string };
    expect(themes.defaultTheme).toBe("mine");
    expect(await (await app.request("/theme.css")).text()).toContain("--surface: #123456;");
  });

  test("a save that changes nothing leaves the file alone, bytes and mtime", async () => {
    const dir = scratch();
    const file = join(dir, "config.json");
    writeFileSync(file, FIXTURE);
    const old = new Date("2001-01-01T00:00:00Z");
    utimesSync(file, old, old);
    const { app, saved } = await setup(dir);
    const res = await app.request(
      "/api/config",
      put({ board: { density: D.board.density }, digest: { at: "08:00" }, priorities: [...PRIORITIES] }),
    );
    expect(res.status).toBe(200);
    expect(readFileSync(file, "utf8")).toBe(FIXTURE);
    expect(statSync(file).mtime.getTime()).toBe(old.getTime());
    expect(saved).toHaveLength(0);
  });

  test("an invalid value is refused with a message and nothing is written", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    const { app, loaded } = await setup(dir);
    const res = await app.request("/api/config", put({ digest: { at: "8am" }, board: { doneWindowDays: -1 } }));
    expect(res.status).toBe(400);
    const { error } = (await res.json()) as { error: { message: string } };
    expect(error.message).toContain('digest.at must be a 24-hour time "HH:MM"');
    expect(error.message).toContain("board.doneWindowDays must be an integer >= 0");
    expect(readFileSync(join(dir, "config.json"), "utf8")).toBe(FIXTURE);
    expect(loaded.config.digest).toEqual({ at: "08:00" });
  });

  test("an unknown theme or a key the modal doesn't own is refused", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    const { app } = await setup(dir);
    expect((await app.request("/api/config", put({ theme: "nope" }))).status).toBe(400);
    expect((await app.request("/api/config", put({ links: [] }))).status).toBe(400);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toBe(FIXTURE);
  });

  test("creates config.json when there is none", async () => {
    const dir = join(scratch(), "abacus");
    const { app } = await setup(dir);
    expect((await app.request("/api/config", put({ colorScheme: SCHEME }))).status).toBe(200);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toBe(`{\n  "colorScheme": "${SCHEME}"\n}\n`);
  });

  test("writes through a symlinked file and a symlinked directory, leaving the links in place", async () => {
    const real = scratch();
    writeFileSync(join(real, "config.json"), FIXTURE);
    const linkedFile = scratch();
    symlinkSync(join(real, "config.json"), join(linkedFile, "config.json"));
    const linkedDir = join(scratch(), "abacus");
    symlinkSync(real, linkedDir);

    await (await setup(linkedFile)).app.request("/api/config", put({ me: "Alex" }));
    expect(lstatSync(join(linkedFile, "config.json")).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(real, "config.json"), "utf8")).toContain('"me": "Alex"');

    await (await setup(linkedDir)).app.request("/api/config", put({ me: "Jo" }));
    expect(lstatSync(linkedDir).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(real, "config.json"), "utf8")).toContain('"me": "Jo"');
    expect(readdirSync(real)).toEqual(["config.json"]);
  });
});

/** The title the test notification should have for the one overdue bead `setup` seeds. */
const expectedTitle = () =>
  testDigestMessage(
    collectDigest([bead("t-1", { due_at: "2000-01-01T00:00:00Z" })], Date.now(), {
      at: "08:00",
      workdaysOnly: false,
      overdue: true,
    }),
  ).message.title;

describe("POST /api/digest/test", () => {
  test("delivers today's digest now and never records the day", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    const state = join(scratch(), "state");
    const sent: DigestMessage[] = [];
    const { app, store } = await setup(dir, { notify: (m) => sent.push(m), state });
    await store.start();
    const res = await app.request("/api/digest/test", { method: "POST" });
    const body = (await res.json()) as DigestTestResponse;
    expect(body).toMatchObject({ delivered: true, sample: false });
    expect(body.title).toBe(expectedTitle());
    expect(sent).toEqual([{ title: body.title, body: body.body }]);
    expect(() => readdirSync(state)).toThrow();
    store.stop();
  });

  test("works without a digest key, and outside the app says it wasn't shown", async () => {
    const dir = scratch();
    const { app, store } = await setup(dir);
    await store.start();
    const body = (await (await app.request("/api/digest/test", { method: "POST" })).json()) as DigestTestResponse;
    expect(body.delivered).toBe(false);
    expect(body.title).toBe(expectedTitle());
    store.stop();
  });
});

test("the test notification is a sample when nothing is due or overdue", () => {
  const settings = { at: "08:00", workdaysOnly: false, overdue: true };
  const { message, sample } = testDigestMessage(collectDigest([bead("t-1")], Date.now(), settings));
  expect(sample).toBe(true);
  expect(message.title.length).toBeGreaterThan(0);
});

describe("withOwnedSettings via a save", () => {
  test("a hand edit to lanes on disk waits for a restart", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    const { app, loaded } = await setup(dir);
    mkdirSync(join(dir, "themes"), { recursive: true });
    writeFileSync(join(dir, "config.json"), FIXTURE.replace('"name": "Backlog"', '"name": "Inbox"'));
    await app.request("/api/config", put({ me: "Alex" }));
    expect(loaded.config.board.lanes[0]?.name).toBe("Backlog");
    expect(loaded.config.me).toBe("Alex");
  });
});

describe("attention.showWaiting and waitingPrefix", () => {
  test("showWaiting is saved from the drawer's switch, and back to the default removes it", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    const { app, loaded } = await setup(dir);
    const off = await app.request("/api/config", put({ attention: { showWaiting: false } }));
    expect(off.status).toBe(200);
    expect(((await off.json()) as SettingsResponse).config.attention.showWaiting).toBe(false);
    expect(loaded.config.attention.showWaiting).toBe(false);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toContain('"showWaiting": false');
    await app.request("/api/config", put({ attention: { showWaiting: true } }));
    expect(readFileSync(join(dir, "config.json"), "utf8")).not.toContain("showWaiting");
  });

  test("a hand edit to waitingPrefix on disk waits for a restart", async () => {
    const dir = scratch();
    writeFileSync(join(dir, "config.json"), FIXTURE);
    const { app, loaded } = await setup(dir);
    // FIXTURE has no attention block, so put one in at the top.
    const edited = FIXTURE.replace("{\n", '{\n  "attention": { "waitingPrefix": "on:" },\n');
    writeFileSync(join(dir, "config.json"), edited);
    expect(readFileSync(join(dir, "config.json"), "utf8")).toContain('"waitingPrefix": "on:"');
    const res = await app.request("/api/config", put({ me: "Alex" }));
    expect(((await res.json()) as SettingsResponse).config.attention.waitingPrefix).toBe("waiting:");
    expect(loaded.config.attention.waitingPrefix).toBe("waiting:");
    expect(loaded.config.me).toBe("Alex");
  });
});

describe("POST /api/config/open", () => {
  test("opens config.json, or says why it couldn't", async () => {
    const dir = scratch();
    let opened = 0;
    const ok = await setup(dir, { openConfig: async () => (opened++, null) });
    expect((await ok.app.request("/api/config/open", { method: "POST" })).status).toBe(200);
    expect(opened).toBe(1);

    const missing = await setup(dir, { openConfig: async () => "~/x/config.json doesn't exist yet" });
    const res = await missing.app.request("/api/config/open", { method: "POST" });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain("doesn't exist yet");

    const none = await setup(dir);
    expect((await none.app.request("/api/config/open", { method: "POST" })).status).toBe(503);
  });
});
