/**
 * Date helpers for the board. bd stores due_at and defer_until as local
 * midnight expressed in UTC, so they are always read back through `new Date`
 * and shown in local time, never sliced as strings.
 */

export const DAY_MS = 86_400_000;

/** Local midnight of the day containing `t` (ms since epoch). */
export function startOfLocalDay(t: number): Date {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** The local calendar day of an ISO timestamp, as local midnight; null for null. */
export function localDay(iso: string | null): Date | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : startOfLocalDay(t);
}

/** Whole calendar days from `from` to `to` (both local midnights). DST-safe. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

/** "YYYY-MM-DD" for a local date (what the due and defer mutations take). */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "Nov 17", or "Nov 17, 2027" outside the current year. */
export function fmtDay(d: Date, now: number): string {
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export interface DueInfo {
  text: string;
  /** overdue: past due; soon: today or tomorrow; plain: anything else. */
  tone: "overdue" | "soon" | "plain";
  /** Full sentence for the tooltip and screen readers. */
  title: string;
}

/**
 * The minimal date shown on a card: the defer date for deferred beads,
 * otherwise the due date (relative when close, understated once done).
 */
export function dueInfo(
  bead: { due_at: string | null; defer_until: string | null },
  opts: { now: number; deferred: boolean; done: boolean },
): DueInfo | null {
  const today = startOfLocalDay(opts.now);
  if (opts.deferred) {
    const d = localDay(bead.defer_until);
    return d
      ? { text: `until ${fmtDay(d, opts.now)}`, tone: "plain", title: `Deferred until ${fmtDay(d, opts.now)}` }
      : { text: "deferred", tone: "plain", title: "Deferred" };
  }
  const d = localDay(bead.due_at);
  if (!d) return null;
  const label = fmtDay(d, opts.now);
  if (opts.done) return { text: label, tone: "plain", title: `Was due ${label}` };
  const n = daysBetween(today, d);
  if (n < 0) return { text: label, tone: "overdue", title: `Overdue by ${-n} day${n === -1 ? "" : "s"}` };
  if (n === 0) return { text: "Today", tone: "soon", title: "Due today" };
  if (n === 1) return { text: "Tomorrow", tone: "soon", title: "Due tomorrow" };
  if (n < 7)
    return { text: d.toLocaleDateString(undefined, { weekday: "short" }), tone: "plain", title: `Due ${label}` };
  return { text: label, tone: "plain", title: `Due ${label}` };
}
