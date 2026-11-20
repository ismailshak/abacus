import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../src/server/defaults.ts";
import type { Config } from "../src/shared/types.ts";
import { helpSections } from "../src/ui/lib/keys.ts";
import {
  addBucketRow,
  addStatusRow,
  assignDeep,
  formProblem,
  isEmptyUpdate,
  removeNameRow,
  settingsForm,
  settingsUpdate,
} from "../src/ui/lib/settings.ts";
import { keyScope } from "../src/ui/lib/view.ts";

const config = (over: Partial<Config> = {}): Config => ({ ...structuredClone(DEFAULT_CONFIG), ...over });

describe("settingsForm", () => {
  test("named statuses first, then the others bd knows; buckets named or in use, sorted", () => {
    const form = settingsForm(config(), ["open", "pinned"], ["b-zoo", "b-work"]);
    expect(form.statusNames.map((r) => r.status)).toEqual([
      "open",
      "in_progress",
      "review",
      "closed",
      "deferred",
      "blocked",
      "pinned",
    ]);
    expect(form.statusNames.at(-1)).toEqual({ status: "pinned", name: "", known: true });
    expect(form.bucketNames).toEqual([
      { bucket: "b-home", name: "Home", known: false },
      { bucket: "b-work", name: "Work", known: true },
      { bucket: "b-zoo", name: "", known: true },
    ]);
  });

  test("no digest key: off, with its defaults ready", () => {
    expect(settingsForm(config(), [], []).digest).toEqual({ on: false, at: "", workdaysOnly: true, overdue: true });
    const on = settingsForm(config({ digest: { at: "08:30", overdue: false } }), [], []).digest;
    expect(on).toEqual({ on: true, at: "08:30", workdaysOnly: true, overdue: false });
  });

  test('the old "default" theme name reads as abacus', () => {
    expect(settingsForm(config({ theme: "default" }), [], []).theme).toBe("abacus");
  });
});

describe("settingsUpdate", () => {
  test("an untouched form changes nothing", () => {
    const c = config({ theme: "default", digest: { at: "08:00" } });
    expect(isEmptyUpdate(settingsUpdate(settingsForm(c, ["pinned"], ["b-zoo"]), c))).toBe(true);
  });

  test("sends only what changed", () => {
    const c = config();
    const form = settingsForm(c, [], []);
    form.theme = "iceberg";
    form.board.density = "compact";
    form.attention.dockBadge = false;
    form.me = "  Alex ";
    expect(settingsUpdate(form, c)).toEqual({
      theme: "iceberg",
      me: "Alex",
      board: { density: "compact" },
      attention: { dockBadge: false },
    });
  });

  test("an emptied number or status name goes back to the default (null)", () => {
    const c = config();
    const form = settingsForm(c, [], []);
    form.board.doneWindowDays = null;
    (form.attention as { staleOpenDays: number | null | undefined }).staleOpenDays = undefined;
    const open = form.statusNames.find((r) => r.status === "open");
    if (open) open.name = " ";
    expect(settingsUpdate(form, c)).toEqual({
      board: { doneWindowDays: null },
      attention: { staleOpenDays: null },
      statusNames: { open: null },
    });
  });

  test("a new status name is set; one left empty stays out", () => {
    const c = config();
    const form = settingsForm(c, ["pinned", "hooked"], []);
    const pinned = form.statusNames.find((r) => r.status === "pinned");
    if (pinned) pinned.name = "Pinned";
    expect(settingsUpdate(form, c)).toEqual({ statusNames: { pinned: "Pinned" } });
  });

  test("digest: turning it off removes it; turning it on sends every field; a change sends just that", () => {
    const off = config({ digest: { at: "08:00" } });
    const f1 = settingsForm(off, [], []);
    f1.digest.on = false;
    expect(settingsUpdate(f1, off)).toEqual({ digest: null });

    const none = config();
    const f2 = settingsForm(none, [], []);
    f2.digest.on = true;
    f2.digest.at = "09:15";
    expect(settingsUpdate(f2, none)).toEqual({ digest: { at: "09:15", workdaysOnly: true, overdue: true } });

    const f3 = settingsForm(off, [], []);
    f3.digest.workdaysOnly = false;
    expect(settingsUpdate(f3, off)).toEqual({ digest: { workdaysOnly: false } });
  });

  test("bucket names go as a whole map, without the emptied ones", () => {
    const c = config();
    const form = settingsForm(c, [], ["b-zoo"]);
    for (const row of form.bucketNames)
      row.name = row.bucket === "b-home" ? "" : row.bucket === "b-zoo" ? "Zoo" : row.name;
    expect(settingsUpdate(form, c)).toEqual({ buckets: { names: { "b-work": "Work", "b-zoo": "Zoo" } } });
  });

  test("priorities go as the whole list, trimmed", () => {
    const c = config();
    const form = settingsForm(c, [], []);
    form.priorities[4] = " Maybe ";
    expect(settingsUpdate(form, c).priorities).toEqual([...DEFAULT_CONFIG.priorities.slice(0, 4), "Maybe"]);
  });
});

describe("formProblem", () => {
  test("a digest needs a time, and every priority a name", () => {
    const form = settingsForm(config(), [], []);
    expect(formProblem(form, config())).toBeNull();
    form.digest.on = true;
    expect(formProblem(form, config())).toBe("Choose a time for the daily digest.");
    form.digest.at = "07:00";
    form.priorities[1] = "  ";
    expect(formProblem(form, config())).toBe("Every priority needs a name.");
  });
});

describe("assignDeep", () => {
  test("writes changed leaves in place, deletes missing keys, keeps objects and equal arrays", () => {
    const target: Record<string, unknown> = {
      a: 1,
      nested: { x: 1, y: 2 },
      list: [1, 2],
      gone: { z: 1 },
    };
    const nested = target.nested;
    const list = target.list;
    assignDeep(target, { a: 2, nested: { x: 1 }, list: [1, 2], added: "yes" });
    expect(target).toEqual({ a: 2, nested: { x: 1 }, list: [1, 2], added: "yes" });
    expect(target.nested).toBe(nested);
    expect(target.list).toBe(list);
    assignDeep(target, { a: 2, nested: { x: 1 }, list: [3], added: "yes" });
    expect(target.list).toEqual([3]);
  });
});

describe("settings scope", () => {
  test("the settings dialog takes the keys over everything, and help opened from it leads with the board", () => {
    const base = { helpOpen: true, modalOpen: true, view: "board" as const, drawerOpen: false, pane: "tree" as const };
    expect(keyScope({ ...base, settingsOpen: true })).toBe("settings");
    expect(keyScope(base)).toBe("help");
    expect(helpSections("settings").context).toBe("board");
  });

  test(", opens settings from the views, listed in help", () => {
    const rows = helpSections("board").everywhere.map((r) => [r.command, r.seqs]);
    expect(rows).toContainEqual(["settings.open", [","]]);
  });
});

describe("adding and removing names", () => {
  const c = () =>
    config({
      statusNames: { open: "To do", legacy: "Old" },
      buckets: { ...DEFAULT_CONFIG.buckets, names: { "b-home": "Home" } },
    });

  test("removing a known row clears its name; any other leaves the list", () => {
    const cfg = c();
    const form = settingsForm(cfg, ["open"], ["b-work"]);
    removeNameRow(form.statusNames, form.statusNames[0]!);
    removeNameRow(
      form.statusNames,
      form.statusNames.find((r) => r.status === "legacy")!,
    );
    removeNameRow(
      form.bucketNames,
      form.bucketNames.find((r) => r.bucket === "b-home")!,
    );
    expect(form.statusNames.map((r) => r.status)).toEqual(["open"]);
    expect(form.statusNames[0]?.name).toBe("");
    expect(settingsUpdate(form, cfg)).toEqual({
      statusNames: { open: null, legacy: null },
      buckets: { names: {} },
    });
  });

  test("an added status is sent under its key; a blank added row sends nothing", () => {
    const cfg = c();
    const form = settingsForm(cfg, ["open"], []);
    addStatusRow(form);
    expect(isEmptyUpdate(settingsUpdate(form, cfg))).toBe(true);
    expect(formProblem(form, cfg)).toBeNull();
    const row = form.statusNames.at(-1)!;
    row.status = " pinned ";
    row.name = "Pinned";
    expect(formProblem(form, cfg)).toBeNull();
    expect(settingsUpdate(form, cfg)).toEqual({ statusNames: { pinned: "Pinned" } });
  });

  test("an added bucket starts with the prefix and goes into buckets.names", () => {
    const cfg = c();
    const form = settingsForm(cfg, [], []);
    addBucketRow(form, cfg);
    const row = form.bucketNames.at(-1)!;
    expect(row.bucket).toBe(cfg.buckets.prefix);
    expect(isEmptyUpdate(settingsUpdate(form, cfg))).toBe(true);
    row.bucket = `${cfg.buckets.prefix}ops`;
    row.name = "Ops";
    expect(settingsUpdate(form, cfg)).toEqual({
      buckets: { names: { "b-home": "Home", [`${cfg.buckets.prefix}ops`]: "Ops" } },
    });
  });

  test("an added row needs a key, a new key, and for buckets the prefix", () => {
    const cfg = c();
    const form = settingsForm(cfg, ["open"], []);
    addStatusRow(form);
    form.statusNames.at(-1)!.name = "X";
    expect(formProblem(form, cfg)).toBe("Give the new status a key.");
    form.statusNames.at(-1)!.status = "open";
    expect(formProblem(form, cfg)).toBe("open is already listed.");
    form.statusNames.pop();
    addBucketRow(form, cfg);
    const row = form.bucketNames.at(-1)!;
    row.bucket = "ops";
    expect(formProblem(form, cfg)).toBe(`A bucket key starts with ${cfg.buckets.prefix}.`);
    row.bucket = "b-home";
    expect(formProblem(form, cfg)).toBe("b-home is already listed.");
  });
});
