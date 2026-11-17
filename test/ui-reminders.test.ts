import { describe, expect, test } from "bun:test";
import { fillReminderText, unknownPlaceholders } from "../src/shared/reminders.ts";
import type { LinkRule } from "../src/shared/types.ts";
import { addReminder, parseReminders, reminderFor, removeReminder } from "../src/ui/lib/reminders.ts";

const RULES: LinkRule[] = [
  {
    from: "id",
    match: "^jx-([a-z]+)(\\d+)$",
    url: "https://tracker.example/browse/{1:upper}-{2}",
    label: "{1:upper}-{2}",
    reminders: {
      progress: { status: "Doing" },
      review: { status: "In review", text: "{label} ({id}, {lane}) -> {status} [{1:lower}]" },
      done: { status: "Done" },
    },
  },
  { from: "external_ref", match: "^gh-(\\d+)$", url: "https://git.example/issues/{1}" },
];
const progress = { key: "progress", name: "In Progress" };
const review = { key: "review", name: "Review" };
const backlog = { key: "backlog", name: "Backlog" };

describe("fillReminderText", () => {
  const v = { label: "ABC-1", status: "Done", lane: "Done", id: "jx-abc1", groups: ["jx-abc1", "abc", "1"] };
  test("named placeholders, groups and filters", () => {
    expect(fillReminderText("{key}/{label} {status} {lane} {id} {1:upper}{2} {9} {x}", v)).toBe(
      "ABC-1/ABC-1 Done Done jx-abc1 ABC1  ",
    );
  });
  test("unknownPlaceholders lists only unsupported names", () => {
    expect(unknownPlaceholders("{label} {status} {1:upper} {lable} {1:title} {lable}")).toEqual(["lable", "1:title"]);
  });
});

describe("reminderFor", () => {
  test("names the external key and target status, with the link", () => {
    expect(reminderFor({ id: "jx-sreng41", external_ref: null }, progress, RULES)).toEqual({
      beadId: "jx-sreng41",
      laneKey: "progress",
      laneName: "In Progress",
      label: "SRENG-41",
      url: "https://tracker.example/browse/SRENG-41",
      status: "Doing",
      text: "Move SRENG-41 to Doing in the tracker.",
    });
  });
  test("custom text with placeholders", () => {
    expect(reminderFor({ id: "jx-sreng41", external_ref: null }, review, RULES)?.text).toBe(
      "SRENG-41 (jx-sreng41, Review) -> In review [sreng]",
    );
  });
  test("a lane the rule does not configure (Backlog) gets none", () => {
    expect(reminderFor({ id: "jx-sreng41", external_ref: null }, backlog, RULES)).toBeNull();
  });
  test("beads that match no rule, or a rule without reminders, get none", () => {
    expect(reminderFor({ id: "w-1", external_ref: null }, progress, RULES)).toBeNull();
    expect(reminderFor({ id: "w-1", external_ref: "gh-3" }, progress, RULES)).toBeNull();
  });
  test("the first rule that matches and configures the lane wins", () => {
    const rules: LinkRule[] = [
      { from: "id", match: "^jx-", url: "https://a.example/{0}" },
      {
        from: "external_ref",
        match: "^jira-(.+)$",
        url: "https://b.example/{1}",
        reminders: { done: { status: "Closed" } },
      },
    ];
    expect(reminderFor({ id: "jx-x1", external_ref: "jira-K-1" }, { key: "done", name: "Done" }, rules)?.url).toBe(
      "https://b.example/K-1",
    );
  });
});

describe("reminder list", () => {
  const r = (beadId: string, status: string) => ({
    beadId,
    laneKey: "done",
    laneName: "Done",
    label: "L",
    url: "u",
    status,
    text: "t",
  });
  test("stacks, with one entry per bead (newest replaces and goes last)", () => {
    let list = addReminder([], r("a", "Doing"));
    list = addReminder(list, r("b", "Doing"));
    list = addReminder(list, r("a", "Done"));
    expect(list.map((x) => `${x.beadId}:${x.status}`)).toEqual(["b:Doing", "a:Done"]);
  });
  test("remove dismisses one bead", () => {
    expect(removeReminder([r("a", "x"), r("b", "x")], "a").map((x) => x.beadId)).toEqual(["b"]);
  });
  test("parseReminders drops malformed storage and duplicates", () => {
    expect(parseReminders(null)).toEqual([]);
    expect(parseReminders("{nope")).toEqual([]);
    expect(parseReminders('{"a":1}')).toEqual([]);
    const stored = JSON.stringify([r("a", "x"), { beadId: 1 }, null, r("a", "y")]);
    expect(parseReminders(stored).map((x) => x.status)).toEqual(["y"]);
  });
});
