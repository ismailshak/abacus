/**
 * Local calendar-day helpers, shared by the board (src/ui/lib/dates.ts) and the server's daily digest. bd stores
 * due_at and defer_until as local midnight expressed in UTC, so they are always read back through `new Date` and
 * handled in local time, never sliced as strings.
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
