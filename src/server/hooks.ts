/**
 * Runs config `hooks` when bd has confirmed a status change made through
 * abacus. The BeadStore only calls `onConfirmed`; everything here happens off
 * the bd write queue, in its own serial queue, so a slow hook never blocks a
 * board write while two quick moves of one bead still reach the external
 * tracker in order. Failures are reported as `hook` events and never touch the
 * bead. Web-standard only: processes start through Runtime.spawn.
 */
import { resolveHook, type ResolvedRun } from "../shared/hooks.ts";
import type { Bead, Hook, Lane, Mutation, ServerEvent } from "../shared/types.ts";
import { SerialQueue } from "./beads/store.ts";
import type { Runtime } from "./runtime.ts";

/** Most recent runs kept for retry. */
export const MAX_RUNS = 50;
/** How much of a failed run's stderr is reported. */
export const STDERR_TAIL_BYTES = 2048;
/** Longest success summary sent to the UI. */
export const SUMMARY_CHARS = 200;

export interface HookRunnerOptions {
  runtime: Runtime;
  hooks: readonly Hook[];
  lanes: readonly Lane[];
  /** Working directory of every run: the config dir. */
  cwd: string;
  /** Where `hook` events go (the store's broadcast). */
  emit: (event: ServerEvent) => void;
  log?: (message: string) => void;
}

/** The last `max` characters of `text`, with a marker when something was cut. */
export function tail(text: string, max = STDERR_TAIL_BYTES): string {
  return text.length <= max ? text : `…${text.slice(text.length - max)}`;
}

/** The last non-empty line of a successful run's stdout, trimmed and capped; "" when it printed nothing. */
export function summaryLine(stdout: string, max = SUMMARY_CHARS): string {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim());
  const last = lines.findLast((l) => l !== "") ?? "";
  return last.length <= max ? last : `${last.slice(0, max - 1)}…`;
}

let fallbackIds = 0;
const newRunId = (): string => globalThis.crypto?.randomUUID?.() ?? `r-${++fallbackIds}`;

export class HookRunner {
  private readonly queue = new SerialQueue();
  /** Insertion-ordered, so the oldest run is the first key. */
  private readonly runs = new Map<string, ResolvedRun>();

  constructor(private readonly opts: HookRunnerOptions) {}

  /** The store's hook point. Only status changes that really changed the status fire hooks. */
  onConfirmed(m: Mutation, before: Bead | undefined, after: Bead | undefined): void {
    if (m.op !== "status" || !before || !after) return;
    const home = this.opts.runtime.homeDir();
    this.opts.hooks.forEach((hook, i) => {
      const run = resolveHook(hook, i, before, after, this.opts.lanes, home);
      if (run) this.enqueue(run);
    });
  }

  /** Queue the same resolved run again. Returns the new run's id, or null for an unknown (or forgotten) run. */
  retry(runId: string): string | null {
    const run = this.runs.get(runId);
    return run ? this.enqueue(run, runId) : null;
  }

  /** Resolves once every queued run has finished. */
  idle(): Promise<void> {
    return this.queue.idle();
  }

  private enqueue(run: ResolvedRun, retryOf?: string): string {
    const runId = newRunId();
    this.runs.set(runId, run);
    if (this.runs.size > MAX_RUNS) this.runs.delete(this.runs.keys().next().value as string);
    void this.queue.run(() => this.execute(runId, run, retryOf));
    return runId;
  }

  private async execute(runId: string, run: ResolvedRun, retryOf: string | undefined): Promise<void> {
    const base = { type: "hook" as const, runId, hook: run.hook, beadId: run.beadId, ...(retryOf ? { retryOf } : {}) };
    let event: ServerEvent;
    try {
      const res = await this.opts.runtime.spawn(run.argv, {
        cwd: this.opts.cwd,
        env: run.env,
        stdin: run.stdin,
        timeoutMs: run.timeoutMs,
      });
      const timedOut = res.timedOut === true;
      const summary = summaryLine(res.stdout);
      event =
        res.code === 0 && !timedOut
          ? { ...base, ok: true, ...(summary ? { summary } : {}) }
          : {
              ...base,
              ok: false,
              code: res.code,
              timedOut,
              stderr: tail(res.stderr),
              message: timedOut ? `timed out after ${run.timeoutMs} ms` : `exited with code ${res.code}`,
            };
    } catch (e) {
      event = {
        ...base,
        ok: false,
        code: -1,
        timedOut: false,
        stderr: "",
        message: e instanceof Error ? e.message : String(e),
      };
    }
    if (event.type === "hook" && !event.ok)
      this.opts.log?.(`abacus: hook "${run.hook}" for ${run.beadId} failed: ${event.message}`);
    this.opts.emit(event);
  }
}
