import { describe, expect, test } from "bun:test";
import {
  collectDigest,
  digestMessage,
  digestSettings,
  digestStatePath,
  DigestScheduler,
  dueToFire,
  fileDigestState,
  targetDay,
  type DigestMessage,
  type DigestSettings,
} from "../src/server/digest.ts";
import { isoDate } from "../src/shared/dates.ts";
import type { Bead } from "../src/shared/types.ts";
import { bead } from "./support/fakes.ts";

/** Local time on a day of November 2026: Tue 17, Thu 19, Fri 20, Sat 21, Sun 22, Mon 23. */
const at = (day: number, hour = 0, minute = 0): number => new Date(2026, 10, day, hour, minute).getTime();
/** A bead due on a local day of November 2026 (bd stores local midnight as an ISO instant). */
const due = (id: string, day: number, over: Partial<Bead> = {}): Bead =>
  bead(id, { title: `Bead ${id}`, due_at: new Date(at(day)).toISOString(), ...over });

const DAILY: DigestSettings = { at: "16:30", workdaysOnly: false, overdue: true };
const WORKDAYS: DigestSettings = { ...DAILY, workdaysOnly: true };
const ids = (beads: Bead[]): string[] => beads.map((b) => b.id);

describe("digestSettings", () => {
  test("no digest key is off; the flags default to workdaysOnly true and overdue true", () => {
    expect(digestSettings(undefined)).toBeNull();
    expect(digestSettings({ at: "09:00" })).toEqual({ at: "09:00", workdaysOnly: true, overdue: true });
    expect(digestSettings({ at: "09:00", workdaysOnly: false, overdue: false })).toEqual({
      at: "09:00",
      workdaysOnly: false,
      overdue: false,
    });
  });
});

describe("targetDay", () => {
  test("is tomorrow without workdaysOnly, weekends included", () => {
    expect(isoDate(targetDay(new Date(at(17)), false))).toBe("2026-11-18");
    expect(isoDate(targetDay(new Date(at(20)), false))).toBe("2026-11-21");
    expect(isoDate(targetDay(new Date(at(21)), false))).toBe("2026-11-22");
  });

  test("is the next workday with workdaysOnly: Friday's is Monday", () => {
    expect(isoDate(targetDay(new Date(at(19)), true))).toBe("2026-11-20");
    expect(isoDate(targetDay(new Date(at(20)), true))).toBe("2026-11-23");
  });

  test("crosses a month end", () => {
    expect(isoDate(targetDay(new Date(2026, 10, 30), false))).toBe("2026-12-01");
  });
});

describe("collectDigest", () => {
  const beads = [
    due("today", 17),
    due("tomorrow", 18),
    due("thu", 19),
    due("late-1", 16),
    due("late-5", 12),
    due("closed-tomorrow", 18, { status: "closed" }),
    due("closed-late", 10, { status: "closed" }),
    bead("no-due"),
  ];

  test("lists beads due tomorrow, then overdue ones most overdue first; due today and closed beads are left out", () => {
    const d = collectDigest(beads, at(17, 16, 30), DAILY);
    expect(ids(d.dueNext)).toEqual(["tomorrow"]);
    expect(ids(d.overdue)).toEqual(["late-5", "late-1"]);
    expect(d.span).toBe(1);
  });

  test("on a Friday with workdaysOnly it covers Saturday through Monday", () => {
    const fri = [due("fri", 20), due("sat", 21), due("sun", 22), due("mon", 23), due("tue", 24)];
    expect(ids(collectDigest(fri, at(20, 17), WORKDAYS).dueNext)).toEqual(["sat", "sun", "mon"]);
    expect(ids(collectDigest(fri, at(20, 17), DAILY).dueNext)).toEqual(["sat"]);
  });

  test("overdue: false leaves overdue beads out", () => {
    expect(collectDigest(beads, at(17, 17), { ...DAILY, overdue: false }).overdue).toEqual([]);
  });

  test("beads due the same day sort by priority, then id", () => {
    const same = [due("b", 18, { priority: 2 }), due("a", 18, { priority: 2 }), due("c", 18, { priority: 0 })];
    expect(ids(collectDigest(same, at(17, 17), DAILY).dueNext)).toEqual(["c", "a", "b"]);
  });
});

describe("digestMessage", () => {
  test("counts in the title, due beads then overdue beads in the body", () => {
    const m = digestMessage(collectDigest([due("t", 18), due("late", 15)], at(17, 17), DAILY))!;
    expect(m.title.match(/\d+/g)).toEqual(["1", "1"]);
    const [dueLine, overdueLine] = m.body.split("\n");
    expect(dueLine).toContain("Bead t");
    expect(overdueLine).toContain("Bead late");
  });

  test("names the target day when it isn't tomorrow, and counts past three titles as more", () => {
    const fri = [due("1", 21), due("2", 22), due("3", 23), due("4", 23), due("5", 23)];
    const m = digestMessage(collectDigest(fri, at(20, 17), WORKDAYS))!;
    expect(m.title).toContain("5");
    expect(m.title).toContain("Monday");
    for (const shown of ["Bead 1", "Bead 2", "Bead 3"]) expect(m.body).toContain(shown);
    for (const hidden of ["Bead 4", "Bead 5"]) expect(m.body).not.toContain(hidden);
    expect(m.body).toContain("+2");
  });

  test("a day with only overdue beads sends just those, or nothing when overdue is off", () => {
    const late = [due("late", 15)];
    const m = digestMessage(collectDigest(late, at(17, 17), DAILY))!;
    expect(m.title).toContain("1");
    expect(m.body).toContain("Bead late");
    expect(m.body).not.toContain("\n");
    expect(digestMessage(collectDigest(late, at(17, 17), { ...DAILY, overdue: false }))).toBeNull();
  });

  test("nothing to report is no message", () => {
    expect(digestMessage(collectDigest([due("today", 17), due("later", 25)], at(17, 17), DAILY))).toBeNull();
  });
});

describe("dueToFire", () => {
  test("fires from `at` on, once a day", () => {
    expect(dueToFire(at(17, 16, 29), DAILY, null)).toBeNull();
    expect(dueToFire(at(17, 16, 30), DAILY, null)).toBe("2026-11-17");
    expect(dueToFire(at(17, 23, 59), DAILY, "2026-11-16")).toBe("2026-11-17");
    expect(dueToFire(at(17, 23, 59), DAILY, "2026-11-17")).toBeNull();
  });

  test("never on a weekend with workdaysOnly", () => {
    expect(dueToFire(at(21, 17), WORKDAYS, null)).toBeNull();
    expect(dueToFire(at(22, 17), WORKDAYS, null)).toBeNull();
    expect(dueToFire(at(21, 17), DAILY, null)).toBe("2026-11-21");
    expect(dueToFire(at(23, 17), WORKDAYS, "2026-11-20")).toBe("2026-11-23");
  });

  test("a missed earlier day is not caught up: before today's `at` nothing fires", () => {
    expect(dueToFire(at(18, 9), DAILY, "2026-11-16")).toBeNull();
  });
});

describe("DigestScheduler", () => {
  function setup(opts: { now: number; lastFired?: string | null; beads?: Bead[] | null }) {
    let now = opts.now;
    let stored = opts.lastFired ?? null;
    let reads = 0;
    const sent: DigestMessage[] = [];
    let beads = opts.beads === undefined ? [due("t", 18)] : opts.beads;
    const scheduler = new DigestScheduler({
      settings: DAILY,
      beads: () => beads,
      state: {
        read: async () => {
          reads++;
          return stored;
        },
        write: async (day) => {
          stored = day;
        },
      },
      deliver: (m) => sent.push(m),
      now: () => now,
    });
    return {
      scheduler,
      sent,
      stored: () => stored,
      reads: () => reads,
      setNow: (t: number) => (now = t),
      setBeads: (b: Bead[] | null) => (beads = b),
    };
  }

  test("fires once at `at`, records the day, and doesn't fire again that day", async () => {
    const s = setup({ now: at(17, 16, 29) });
    await s.scheduler.check();
    expect(s.sent).toEqual([]);
    s.setNow(at(17, 16, 30));
    await s.scheduler.check();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.body).toContain("Bead t");
    expect(s.stored()).toBe("2026-11-17");
    s.setNow(at(17, 18));
    await s.scheduler.check();
    expect(s.sent).toHaveLength(1);
    expect(s.reads()).toBe(1);
  });

  test("a relaunch after today's digest fired doesn't fire it again", async () => {
    const s = setup({ now: at(17, 18), lastFired: "2026-11-17" });
    await s.scheduler.check();
    expect(s.sent).toEqual([]);
  });

  test("a launch or wake past `at` catches up once", async () => {
    const s = setup({ now: at(17, 21), lastFired: "2026-11-16" });
    await s.scheduler.check();
    await s.scheduler.check();
    expect(s.sent).toHaveLength(1);
  });

  test("waits for bd's first load", async () => {
    const s = setup({ now: at(17, 17), beads: null });
    await s.scheduler.check();
    expect(s.sent).toEqual([]);
    expect(s.stored()).toBeNull();
    s.setBeads([due("t", 18)]);
    await s.scheduler.check();
    expect(s.sent).toHaveLength(1);
  });

  test("nothing to report sends nothing but still counts as today's digest", async () => {
    const s = setup({ now: at(17, 17), beads: [due("later", 25)] });
    await s.scheduler.check();
    expect(s.sent).toEqual([]);
    expect(s.stored()).toBe("2026-11-17");
  });
});

describe("digest state file", () => {
  test("lives under XDG_STATE_HOME, else ~/.local/state", () => {
    expect(digestStatePath(() => undefined, "/home/u")).toBe("/home/u/.local/state/abacus/digest.json");
    expect(digestStatePath((n) => (n === "XDG_STATE_HOME" ? "/s" : undefined), "/home/u")).toBe(
      "/s/abacus/digest.json",
    );
  });

  test("round-trips the last fired day; a missing or broken file reads as never", async () => {
    const files = new Map<string, string>();
    const io = {
      read: async (p: string) => files.get(p) ?? null,
      write: async (p: string, text: string) => void files.set(p, text),
    };
    const state = fileDigestState("/s/digest.json", io);
    expect(await state.read()).toBeNull();
    await state.write("2026-11-17");
    expect(await state.read()).toBe("2026-11-17");
    files.set("/s/digest.json", "not json");
    expect(await state.read()).toBeNull();
  });
});
