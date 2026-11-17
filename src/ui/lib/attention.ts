/**
 * What the Big Picture's needs-attention drawer lists: four columns of beads, each
 * filled by a pure selector over the loaded beads. AttentionDrawer.svelte draws
 * whatever `attentionColumns` returns, so a column is filled by writing its
 * selector here; nothing in the components needs to change.
 *
 *   selectOverdue, selectDueSoon   w-l71.5  due dates
 *   selectStale                    w-l71.6  no activity for a while
 *   selectWaiting                  w-l71.8  waiting on someone else
 *
 * Selectors return rows already sorted in display order. Build rows with
 * `attentionRow`, which fills in the title and epic the same way for every column.
 */
import type { Bead } from "../../shared/types.ts";
import { epicOf, shortTitle } from "./bead-info.ts";

export type AttentionKind = "overdue" | "dueSoon" | "waiting" | "stale";

/** How a row's measure is coloured: "overdue" danger, "soon" normal text, "plain" muted. */
export type MeasureTone = "overdue" | "soon" | "plain";

export interface AttentionMeasure {
  /** Short text at the right of the row: "3d late", "in 2d", "5d", "12d idle". */
  text: string;
  tone: MeasureTone;
  /** A longer form for the tooltip, e.g. "Due Mon 3 Nov, 3 days ago". */
  detail?: string;
}

export interface AttentionRow {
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
}

export type AttentionSelector = (input: AttentionInput) => AttentionRow[];

/** Open beads past their due date, most overdue first. TODO(w-l71.5). */
export const selectOverdue: AttentionSelector = () => [];

/** Open beads due within the next few days, soonest first. TODO(w-l71.5). */
export const selectDueSoon: AttentionSelector = () => [];

/** Open beads waiting on someone else, grouped by person. TODO(w-l71.8). */
export const selectWaiting: AttentionSelector = () => [];

/** Open beads with no activity for a while, longest idle first. TODO(w-l71.6). */
export const selectStale: AttentionSelector = () => [];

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

/** Every column with its rows, in ATTENTION_COLUMNS order. */
export function attentionColumns(
  input: AttentionInput,
  columns: readonly AttentionColumnDef[] = ATTENTION_COLUMNS,
): AttentionColumn[] {
  return columns.map(({ select, ...def }) => ({ ...def, rows: select(input) }));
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
    id: b.id,
    title: b.title,
    type: b.issue_type,
    epic: epic ? { id: epic.id, title: shortTitle(epic.title) } : null,
    measure,
    ...(person !== undefined ? { person } : {}),
  };
}

/** The row tooltip: id and full title, then the epic and the measure's detail on their own lines. */
export function attentionTooltip(row: AttentionRow): string {
  const lines = [`${row.id} · ${row.title}`];
  if (row.epic) lines.push(`Epic: ${row.epic.title}`);
  if (row.measure.detail) lines.push(row.measure.detail);
  return lines.join("\n");
}
