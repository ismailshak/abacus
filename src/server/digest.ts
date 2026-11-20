/**
 * The daily digest: once a day at `digest.at` (local time), a notification listing the beads due by the next
 * day and, on a second line, the overdue ones.
 *
 *   targetDay      the last day covered: tomorrow, or with workdaysOnly the next workday
 *   collectDigest  which beads are listed
 *   digestMessage  the notification's title and body, or null when there's nothing to report
 *   dueToFire      whether today's digest should fire now
 *   DigestScheduler checks about once a minute and fires at most once a day
 *
 * The server owns the schedule and the content, since it has the graph and the clock. It delivers by printing
 * `abacus notify <json>` on stdout, which the desktop app (src-tauri) shows as a notification (main.ts).
 *
 * Checking the clock each minute instead of setting one long timer keeps it right across sleep: timers drift
 * while the laptop is closed, and the first check after waking fires a digest missed in the meantime. A quit
 * and relaunch fires once at most, since the last fired day is kept in a small state file. Catch-up covers
 * today only, never a missed earlier day.
 */
import { daysBetween, isoDate, localDay, startOfLocalDay } from "../shared/dates.ts";
import type { Bead, Config } from "../shared/types.ts";

export interface DigestSettings {
  /** "HH:MM", local time. */
  at: string;
  workdaysOnly: boolean;
  overdue: boolean;
}

/** The digest config with its defaults filled in, or null when it's off (no `digest` key). */
export function digestSettings(config: Config["digest"]): DigestSettings | null {
  if (config === undefined) return null;
  return { at: config.at, workdaysOnly: config.workdaysOnly ?? true, overdue: config.overdue ?? true };
}

const isWeekend = (d: Date): boolean => d.getDay() === 0 || d.getDay() === 6;

/** Minutes after local midnight for "HH:MM". */
function minutesOf(at: string): number {
  const [h, m] = at.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * The last day the digest covers, as local midnight: tomorrow, or with `workdaysOnly` the next workday, so
 * Friday's runs through Monday.
 */
export function targetDay(today: Date, workdaysOnly: boolean): Date {
  const d = new Date(today);
  do d.setDate(d.getDate() + 1);
  while (workdaysOnly && isWeekend(d));
  return d;
}

export interface Digest {
  /** Local midnight of the last day covered. */
  through: Date;
  /** Days from today to `through`: 1 for tomorrow, 3 on a Friday with workdaysOnly. */
  span: number;
  /** Not closed beads due after today and on or before `through`, soonest first. */
  dueNext: Bead[];
  /** Not closed beads due before today, most overdue first. Empty when `overdue` is off. */
  overdue: Bead[];
}

/**
 * The beads the digest lists at `now`. Not closed counts as open, the same rule as the Big Picture's
 * needs-attention drawer, which the notification opens. Beads due today are in neither list.
 */
export function collectDigest(beads: Iterable<Bead>, now: number, settings: DigestSettings): Digest {
  const today = startOfLocalDay(now);
  const through = targetDay(today, settings.workdaysOnly);
  const span = daysBetween(today, through);
  const dueNext: { b: Bead; n: number }[] = [];
  const overdue: { b: Bead; n: number }[] = [];
  for (const b of beads) {
    if (b.status === "closed") continue;
    const day = localDay(b.due_at);
    if (!day) continue;
    const n = daysBetween(today, day);
    if (n < 0) {
      if (settings.overdue) overdue.push({ b, n });
    } else if (n >= 1 && n <= span) dueNext.push({ b, n });
  }
  const order = (x: { b: Bead; n: number }, y: { b: Bead; n: number }): number =>
    x.n - y.n || x.b.priority - y.b.priority || x.b.id.localeCompare(y.b.id);
  return {
    through,
    span,
    dueNext: dueNext.sort(order).map((d) => d.b),
    overdue: overdue.sort(order).map((d) => d.b),
  };
}

export interface DigestMessage {
  title: string;
  body: string;
}

/** Titles listed per line before the rest are counted as "+N more". */
const LISTED = 3;

function listTitles(beads: Bead[]): string {
  const shown = beads.slice(0, LISTED).map((b) => b.title);
  const rest = beads.length - shown.length;
  return rest > 0 ? `${shown.join(" · ")} +${rest} more` : shown.join(" · ");
}

/**
 * The notification for a digest, or null when there's nothing to report. Title: the counts ("2 due tomorrow,
 * 1 overdue", "3 due by Monday", "1 overdue"). Body: the due beads' titles, then the overdue ones on a second line.
 */
export function digestMessage(digest: Digest): DigestMessage | null {
  const { dueNext, overdue } = digest;
  if (dueNext.length === 0 && overdue.length === 0) return null;
  const when = coverage(digest);
  const counts: string[] = [];
  const lines: string[] = [];
  if (dueNext.length > 0) {
    counts.push(`${dueNext.length} due ${when}`);
    lines.push(`Due: ${listTitles(dueNext)}`);
  }
  if (overdue.length > 0) {
    counts.push(`${overdue.length} overdue`);
    lines.push(`Overdue: ${listTitles(overdue)}`);
  }
  return { title: counts.join(", "), body: lines.join("\n") };
}

/** "tomorrow", or "by Monday" when the digest covers more than one day. */
function coverage({ span, through }: Digest): string {
  return span === 1 ? "tomorrow" : `by ${through.toLocaleDateString("en-US", { weekday: "long" })}`;
}

/**
 * The settings modal's test notification: today's digest with its title marked "Test:", or when nothing is due or
 * overdue (a real digest would stay quiet) a sample that says so.
 */
export function testDigestMessage(digest: Digest): { message: DigestMessage; sample: boolean } {
  const real = digestMessage(digest);
  if (real !== null) return { message: { title: `Test: ${real.title}`, body: real.body }, sample: false };
  return {
    message: {
      title: "Test: nothing due",
      body: `Nothing is due ${coverage(digest)} or overdue. When something is, the daily digest lists it here.`,
    },
    sample: true,
  };
}

/**
 * Today's date ("YYYY-MM-DD") when the digest should fire at `now`, else null: before `at`, on a weekend with
 * workdaysOnly, or already fired today (`lastFired`). Past `at` with today not yet fired is a catch-up: a
 * launch or a wake after `at` fires once.
 */
export function dueToFire(now: number, settings: DigestSettings, lastFired: string | null): string | null {
  const d = new Date(now);
  if (settings.workdaysOnly && isWeekend(d)) return null;
  const today = isoDate(d);
  if (lastFired === today) return null;
  return d.getHours() * 60 + d.getMinutes() >= minutesOf(settings.at) ? today : null;
}

/** Where the last fired day is kept, so a quit and relaunch doesn't fire twice. */
export interface DigestState {
  /** The last day the digest fired, "YYYY-MM-DD", or null if never (or unreadable). */
  read(): Promise<string | null>;
  write(day: string): Promise<void>;
}

export interface DigestOptions {
  settings: DigestSettings;
  /** The loaded beads, or null while bd hasn't loaded yet. */
  beads: () => Iterable<Bead> | null;
  state: DigestState;
  /** Show the notification. */
  deliver: (message: DigestMessage) => void;
  now?: () => number;
  log?: (message: string) => void;
}

/** How often the clock is checked. */
export const CHECK_MS = 60_000;

export class DigestScheduler {
  /** The last fired day, read from the state once, then kept here. Undefined until read. */
  private lastFired: string | null | undefined;
  private checking = false;

  constructor(private readonly opts: DigestOptions) {}

  /**
   * Fire today's digest if it's due. Records the day before delivering, so a failure to deliver can't make it
   * fire again; a day with nothing to report counts as fired too.
   */
  async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const beads = this.opts.beads();
      if (beads === null) return;
      if (this.lastFired === undefined) this.lastFired = await this.opts.state.read().catch(() => null);
      const now = (this.opts.now ?? Date.now)();
      const day = dueToFire(now, this.opts.settings, this.lastFired);
      if (day === null) return;
      this.lastFired = day;
      await this.opts.state.write(day).catch((e: unknown) => {
        this.opts.log?.(`abacus: could not save the digest state: ${e instanceof Error ? e.message : String(e)}`);
      });
      const message = digestMessage(collectDigest(beads, now, this.opts.settings));
      if (message !== null) this.opts.deliver(message);
    } finally {
      this.checking = false;
    }
  }

  /** Check now, then every `intervalMs`. Returns a function that stops it. */
  start(intervalMs = CHECK_MS): () => void {
    void this.check();
    const timer = setInterval(() => void this.check(), intervalMs);
    return () => clearInterval(timer);
  }
}

/** Reads and writes `{ "lastFired": "YYYY-MM-DD" }` in a JSON file. A missing or unreadable file reads as null. */
export function fileDigestState(
  path: string,
  io: { read: (path: string) => Promise<string | null>; write: (path: string, text: string) => Promise<void> },
): DigestState {
  return {
    async read() {
      const text = await io.read(path);
      if (text === null) return null;
      try {
        const v = (JSON.parse(text) as { lastFired?: unknown }).lastFired;
        return typeof v === "string" ? v : null;
      } catch {
        return null;
      }
    },
    write: (day) => io.write(path, `${JSON.stringify({ lastFired: day })}\n`),
  };
}

/** The state file: $XDG_STATE_HOME/abacus/digest.json, else ~/.local/state/abacus/digest.json. Not in config.json. */
export function digestStatePath(env: (name: string) => string | undefined, home: string): string {
  const base = env("XDG_STATE_HOME");
  return `${base && base.length > 0 ? base : `${home}/.local/state`}/abacus/digest.json`;
}
