/**
 * What the Big Picture's needs-attention drawer lists: four columns of beads, each
 * filled by a pure selector over the loaded beads. AttentionDrawer.svelte draws
 * whatever `attentionColumns` returns, so a column is filled by writing its
 * selector here; nothing in the components needs to change.
 *
 *   selectOverdue, selectDueSoon  due dates
 *   selectStale                   no activity for a while
 *   selectWaiting                 waiting on someone else
 *
 * Selectors return rows already sorted in display order. Build rows with
 * `attentionRow`, which fills in the title and epic the same way for every column.
 *
 * Days are local calendar days, the same convention as the board's due dates (lib/dates.ts): a bead due
 * today is 0 days away however late in the day it is, and one updated yesterday evening is 1 day idle
 * this morning.
 */
import type { Bead, Config } from "../../shared/types.ts";
import { waitingPeople, waitingPrefixIn } from "../../shared/waiting.ts";
import { epicOf, shortTitle } from "./bead-info.ts";
import { isDeferred } from "./board.ts";
import { daysBetween, fmtDay, localDay, startOfLocalDay } from "./dates.ts";

export type AttentionKind = "overdue" | "dueSoon" | "waiting" | "stale";

/** How a row's measure is coloured: "overdue" danger, "soon" warning amber, "plain" muted. */
export type MeasureTone = "overdue" | "soon" | "plain";

export interface AttentionMeasure {
  /** Short text at the right of the row: "3d late", "in 2d", "5d", "12d idle". */
  text: string;
  tone: MeasureTone;
  /** A longer form for the tooltip, e.g. "Due Mon 3 Nov, 3 days ago". */
  detail?: string;
  /** The same as `detail` in label/value parts, for the drawn tooltip: { label: "Due", value: "Nov 3", note: "3 days ago" }. */
  facts?: AttentionFact[];
}

export interface AttentionFact {
  label: string;
  value: string;
  /** Secondary text after the value, drawn muted. */
  note?: string;
}

export interface AttentionRow {
  /** Unique within a column: the bead id, except in Waiting on where a bead repeats once per person. */
  key: string;
  /** The bead. */
  id: string;
  title: string;
  /** The issue type, for the type icon. */
  type: string;
  /** The nearest epic up the parent chain, title without its tracker key. */
  epic: { id: string; title: string } | null;
  measure: AttentionMeasure;
  /** Who the bead waits on (Waiting on column), shown as a chip before the title. */
  person?: string;
}

export interface AttentionInput {
  /** Every loaded bead. */
  beads: Iterable<Bead>;
  byId: ReadonlyMap<string, Bead>;
  /** Epoch ms, for date arithmetic; the drawer passes a clock that ticks each minute. */
  now: number;
  /** The configured user (config.me), for "waiting on someone else". */
  me: string;
  /** Windows and thresholds (config.attention). */
  settings: AttentionSettings;
  /**
   * When each waiting label was added: bead id -> label -> ISO time (GET /api/waiting). A label missing here
   * (events not loaded yet, or none recorded) counts from the bead's updated_at.
   */
  waitingSince?: ReadonlyMap<string, Readonly<Record<string, string>>>;
}

export type AttentionSettings = Config["attention"];

export type AttentionSelector = (input: AttentionInput) => AttentionRow[];

const plural = (n: number): string => `${n} day${n === 1 ? "" : "s"}`;
const byIdThen = (a: Bead, b: Bead): number => a.id.localeCompare(b.id);

/** Local calendar days from today to the bead's due day (negative once past); null without a due date. */
function daysUntilDue(b: Bead, today: Date): { n: number; day: Date } | null {
  const day = localDay(b.due_at);
  return day ? { n: daysBetween(today, day), day } : null;
}

/** Not closed beads with a due date, with their distance from today, soonest first. */
function dueBeads({ beads, now }: AttentionInput): { b: Bead; n: number; day: Date }[] {
  const today = startOfLocalDay(now);
  const out: { b: Bead; n: number; day: Date }[] = [];
  for (const b of beads) {
    if (b.status === "closed") continue;
    const due = daysUntilDue(b, today);
    if (due) out.push({ b, ...due });
  }
  return out.sort((x, y) => x.n - y.n || x.b.priority - y.b.priority || byIdThen(x.b, y.b));
}

/** Not closed beads whose due day is before today, most overdue first. Epics count. Due today is not overdue. */
export const selectOverdue: AttentionSelector = (input) =>
  dueBeads(input)
    .filter((d) => d.n < 0)
    .map(({ b, n, day }) =>
      attentionRow(b, input.byId, {
        text: `${-n}d late`,
        tone: "overdue",
        detail: `Due ${fmtDay(day, input.now)}, ${plural(-n)} ago`,
        facts: [{ label: "Due", value: fmtDay(day, input.now), note: `${plural(-n)} ago` }],
      }),
    );

/**
 * Not closed beads due today or within `settings.dueSoonDays` days, soonest first. A separate list from
 * Overdue: a bead is in one or the other.
 */
export const selectDueSoon: AttentionSelector = (input) =>
  dueBeads(input)
    .filter((d) => d.n >= 0 && d.n <= input.settings.dueSoonDays)
    .map(({ b, n, day }) =>
      attentionRow(b, input.byId, {
        text: n === 0 ? "today" : `in ${n}d`,
        tone: "soon",
        detail: n === 0 ? "Due today" : `Due ${fmtDay(day, input.now)}, in ${plural(n)}`,
        facts: [
          n === 0
            ? { label: "Due", value: "Today" }
            : { label: "Due", value: fmtDay(day, input.now), note: `in ${plural(n)}` },
        ],
      }),
    );

/**
 * Whether anything is overdue or due soon: entering the Big Picture opens the drawer only then. Waiting on
 * and Stale don't count.
 */
export function anythingDue(input: AttentionInput): boolean {
  return selectOverdue(input).length > 0 || selectDueSoon(input).length > 0;
}

/**
 * Not closed, not deferred beads (epics excluded: their activity shows through their children) idle for at least the threshold (calendar days since updated_at, so a bead
 * exactly `staleActiveDays` or `staleOpenDays` old is in), longest idle first.
 */
export const selectStale: AttentionSelector = ({ beads, byId, now, settings }) => {
  // Statuses that count as moving go stale on the shorter threshold.
  const active = new Set(settings.activeStatuses);
  const today = startOfLocalDay(now);
  const out: { b: Bead; idle: number; day: Date }[] = [];
  for (const b of beads) {
    if (b.status === "closed" || b.issue_type === "epic" || isDeferred(b, now)) continue;
    const day = localDay(b.updated_at);
    if (!day) continue;
    const idle = daysBetween(day, today);
    const limit = active.has(b.status) ? settings.staleActiveDays : settings.staleOpenDays;
    if (idle >= limit) out.push({ b, idle, day });
  }
  return out
    .sort((x, y) => y.idle - x.idle || byIdThen(x.b, y.b))
    .map(({ b, idle, day }) =>
      attentionRow(b, byId, {
        text: `${idle}d idle`,
        tone: "plain",
        detail: `No update since ${fmtDay(day, now)}, ${plural(idle)} ago`,
        facts: [{ label: "Last update", value: fmtDay(day, now), note: `${plural(idle)} ago` }],
      }),
    );
};

/**
 * Not closed beads with a waiting label (`attention.waitingPrefix` plus a name), one row per person, sorted by
 * name (then longest wait).
 * The wait runs from when the label was added (`waitingSince`), else from the bead's updated_at.
 */
export const selectWaiting: AttentionSelector = ({ beads, byId, now, settings, waitingSince }) => {
  const today = startOfLocalDay(now);
  const out: { b: Bead; name: string; label: string; day: Date; exact: boolean }[] = [];
  for (const b of beads) {
    if (b.status === "closed") continue;
    for (const { label, name } of waitingPeople(b.labels, waitingPrefixIn(settings))) {
      const added = waitingSince?.get(b.id)?.[label];
      const day = localDay(added ?? b.updated_at);
      if (day) out.push({ b, name, label, day, exact: added !== undefined });
    }
  }
  return out
    .sort((x, y) => x.name.localeCompare(y.name) || x.day.getTime() - y.day.getTime() || byIdThen(x.b, y.b))
    .map(({ b, name, day, exact }) => {
      const n = Math.max(0, daysBetween(day, today));
      const since = `${exact ? "Since" : "Last updated"} ${fmtDay(day, now)}`;
      return attentionRow(
        b,
        byId,
        {
          text: n === 0 ? "today" : `${n}d`,
          tone: "plain",
          detail: `Waiting on ${name}. ${since}${n === 0 ? "" : `, ${plural(n)} ago`}`,
          facts: [
            { label: "Waiting on", value: name },
            {
              label: exact ? "Since" : "Last update",
              value: fmtDay(day, now),
              ...(n === 0 ? {} : { note: `${plural(n)} ago` }),
            },
          ],
        },
        name,
      );
    });
};

export interface AttentionColumnDef {
  kind: AttentionKind;
  /** Column heading. */
  label: string;
  /** The word in the closed drawer's summary bar: "3 overdue". */
  summary: string;
  /** The muted line an empty column shows under its heading. */
  empty: string;
  select: AttentionSelector;
}

/** The drawer's columns, left to right. */
export const ATTENTION_COLUMNS: readonly AttentionColumnDef[] = [
  { kind: "overdue", label: "Overdue", summary: "overdue", empty: "Nothing overdue", select: selectOverdue },
  { kind: "dueSoon", label: "Due soon", summary: "due soon", empty: "Nothing due soon", select: selectDueSoon },
  { kind: "waiting", label: "Waiting on", summary: "waiting", empty: "Not waiting on anyone", select: selectWaiting },
  { kind: "stale", label: "Stale", summary: "stale", empty: "Nothing stale", select: selectStale },
];

export interface AttentionColumn extends Omit<AttentionColumnDef, "select"> {
  rows: AttentionRow[];
}

/** Every column with its rows, in ATTENTION_COLUMNS order. Waiting on is left out when there is no waiting prefix. */
export function attentionColumns(
  input: AttentionInput,
  columns: readonly AttentionColumnDef[] = ATTENTION_COLUMNS,
): AttentionColumn[] {
  // Each selector walks `beads`; a one-shot iterable (a Map's values()) would be spent by the first column.
  const shared: AttentionInput = { ...input, beads: [...input.beads] };
  return columns
    .filter((c) => c.kind !== "waiting" || waitingPrefixIn(input.settings) !== "")
    .map(({ select, ...def }) => ({ ...def, rows: select(shared) }));
}

/** A row for a bead: its title, type and epic, plus the column's measure (and person, for Waiting on). */
export function attentionRow(
  b: Bead,
  byId: ReadonlyMap<string, Bead>,
  measure: AttentionMeasure,
  person?: string,
): AttentionRow {
  const epic = epicOf(b, byId);
  return {
    key: person !== undefined ? `${b.id}\u0000${person}` : b.id,
    id: b.id,
    title: b.title,
    type: b.issue_type,
    epic: epic ? { id: epic.id, title: shortTitle(epic.title) } : null,
    measure,
    ...(person !== undefined ? { person } : {}),
  };
}

/** The row tooltip as plain text, the accessible label: id and full title, then the epic and the measure's detail on their own lines. */
export function attentionTooltip(row: AttentionRow): string {
  const lines = [`${row.id} · ${row.title}`];
  if (row.epic) lines.push(`Epic: ${row.epic.title}`);
  if (row.measure.detail) lines.push(row.measure.detail);
  return lines.join("\n");
}

/**
 * A string that changes exactly when the Waiting on column needs fresh label-add times: the open beads with
 * waiting labels, each with its updated_at (a label change touches it). "" when nothing waits.
 */
export function waitingKey(beads: Iterable<Bead>, prefix: string): string {
  const parts: string[] = [];
  for (const b of beads) {
    if (b.status === "closed") continue;
    const people = waitingPeople(b.labels, prefix);
    if (people.length > 0) parts.push(`${b.id}|${people.map((p) => p.label).join(",")}|${b.updated_at}`);
  }
  return parts.sort().join("\n");
}
