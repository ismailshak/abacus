/**
 * BeadsBackend over the bd CLI: reads with `bd list --json`, writes with
 * `bd update/close/reopen/dep/delete --json`, and watches the .beads directory.
 * Every bd call is an argument array (never a shell string) through Runtime.spawn.
 */
import { deleteIds } from "../../shared/mutations.ts";
import type { Bead, Mutation, StatusDef, TextField } from "../../shared/types.ts";
import type { Runtime, SpawnResult } from "../runtime.ts";
import { BackendError, type BeadsBackend, type WriteResult } from "./backend.ts";
import { bdErrorMessage, normalizeList, normalizePatch, normalizeStatuses, tryJson } from "./bd-json.ts";

const TEXT_FLAGS: Record<TextField, string> = {
  title: "--title",
  description: "--description",
  design: "--design",
  acceptance_criteria: "--acceptance",
  notes: "--notes",
};

/** One bd invocation. `output` says how to read its stdout. */
export interface BdCommand {
  args: string[];
  output: "issues" | "none" | "delete";
}

const update = (id: string, ...flags: string[]): BdCommand => ({
  args: ["update", id, ...flags, "--json"],
  output: "issues",
});

/**
 * The bd commands for a mutation, in order. Pure; `view` is the graph the
 * mutation was checked against. Values always use the --flag=value form so a
 * value starting with "-" is never read as a flag.
 */
export function planCommands(m: Mutation, view: ReadonlyMap<string, Bead>, bucketPrefix: string): BdCommand[] {
  const bead = view.get(m.id);
  switch (m.op) {
    case "status": {
      const wasClosed = bead?.status === "closed";
      if (m.status === "closed") {
        if (wasClosed) return [];
        const flags = [...(m.reason ? [`--reason=${m.reason}`] : []), ...(m.force ? ["--force"] : [])];
        return [{ args: ["close", m.id, ...flags, "--json"], output: "issues" }];
      }
      const steps: BdCommand[] = wasClosed ? [{ args: ["reopen", m.id, "--json"], output: "issues" }] : [];
      if (m.status === "in_progress") {
        // --claim refuses an issue assigned to someone else even with --force; clear the assignee first.
        if (m.force && bead?.assignee) steps.push(update(m.id, "--assignee=", "--force"));
        steps.push(update(m.id, "--claim"));
      } else if (!(wasClosed && m.status === "open")) {
        steps.push(update(m.id, `--status=${m.status}`));
      }
      return steps;
    }
    case "priority":
      return [update(m.id, `--priority=${m.priority}`)];
    case "text":
      return [update(m.id, `${TEXT_FLAGS[m.field]}=${m.value}`)];
    case "assignee":
      return [update(m.id, `--assignee=${m.assignee}`, ...(m.force ? ["--force"] : []))];
    case "due":
      return [update(m.id, `--due=${m.date ?? ""}`)];
    case "defer":
      return [update(m.id, `--defer=${m.date ?? ""}`)];
    case "bucket": {
      // Swap buckets in one update so the bead never has zero or two.
      const others = (bead?.labels ?? []).filter((l) => l.startsWith(bucketPrefix) && l !== m.bucket);
      return [
        update(m.id, `--add-label=${m.bucket}`, ...(others.length ? [`--remove-label=${others.join(",")}`] : [])),
      ];
    }
    case "labels": {
      const flags = [
        ...(m.add?.length ? [`--add-label=${m.add.join(",")}`] : []),
        ...(m.remove?.length ? [`--remove-label=${m.remove.join(",")}`] : []),
      ];
      return [update(m.id, ...flags)];
    }
    case "dep-add":
      return [
        {
          args: ["dep", "add", m.id, `--depends-on=${m.dependsOn}`, `--type=${m.type ?? "blocks"}`, "--json"],
          output: "none",
        },
      ];
    case "dep-remove":
      return [{ args: ["dep", "remove", m.id, m.dependsOn, "--json"], output: "none" }];
    case "delete":
      return [{ args: ["delete", ...deleteIds(m, view), "--force", "--json"], output: "delete" }];
  }
}

export interface BdCliOptions {
  runtime: Runtime;
  /** Directory holding .beads; bd runs with this as its working directory. */
  beadsDir: string;
  /** Bucket label prefix (config buckets.prefix). */
  bucketPrefix: string;
  /** bd binary; default "bd" (env ABACUS_BD overrides). */
  bin?: string;
  timeoutMs?: number;
  /** Quiet period before a burst of file events counts as one change. */
  debounceMs?: number;
}

/** bd refusals that `force` overrides, by error code. */
export function refusalCode(message: string): "claimed" | "blocked" | "bd_failed" {
  if (/already (claimed|assigned)/i.test(message)) return "claimed";
  if (/cannot close|--force to override/i.test(message)) return "blocked";
  return "bd_failed";
}

export class BdCliBackend implements BeadsBackend {
  private readonly bin: string;
  private readonly beadsPath: string;
  /** Storage fingerprint read just before the last full load; null when unknown. */
  private loadedFingerprint: string | null = null;

  constructor(private readonly opts: BdCliOptions) {
    this.bin = opts.bin ?? opts.runtime.env("ABACUS_BD") ?? "bd";
    this.beadsPath = `${opts.beadsDir.replace(/\/+$/, "") || "/"}/.beads`;
  }

  private async run(args: string[]): Promise<SpawnResult> {
    try {
      return await this.opts.runtime.spawn([this.bin, ...args], {
        cwd: this.opts.beadsDir,
        env: { BD_NON_INTERACTIVE: "1", NO_COLOR: "1" },
        timeoutMs: this.opts.timeoutMs ?? 60_000,
      });
    } catch (e) {
      throw new BackendError("bd_failed", `cannot run ${this.bin}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Run a read; any failure is an Error with bd's message. */
  private async read(args: string[]): Promise<unknown> {
    const res = await this.run(args);
    if (res.code !== 0) throw new BackendError("bd_failed", `bd ${args[0]}: ${bdErrorMessage(res)}`);
    const json = tryJson(res.stdout);
    if (json === undefined) throw new BackendError("bd_failed", `bd ${args[0]} did not print JSON`);
    return json;
  }

  async loadAll(): Promise<Bead[]> {
    const fingerprint = await this.fingerprint();
    const beads = normalizeList(await this.read(["list", "--all", "-n", "0", "--json"]));
    this.loadedFingerprint = fingerprint;
    return beads;
  }

  async loadStatuses(): Promise<StatusDef[]> {
    return normalizeStatuses(await this.read(["statuses", "--json"]));
  }

  /** `bd list --id` rather than `bd show`: same shape as loadAll, and it does not touch .beads/last-touched. */
  async loadOne(id: string): Promise<Bead | null> {
    const list = normalizeList(await this.read(["list", "--all", "--id", id, "-n", "0", "--json"]));
    return list.find((b) => b.id === id) ?? null;
  }

  async write(m: Mutation, view: ReadonlyMap<string, Bead>): Promise<WriteResult> {
    if (m.op === "text") await this.checkBase(m);
    const commands = planCommands(m, view, this.opts.bucketPrefix);
    const result: WriteResult = { patches: [], deleted: [] };
    for (const cmd of commands) {
      const res = await this.run(cmd.args);
      if (res.code !== 0) {
        const message = bdErrorMessage(res);
        throw new BackendError(refusalCode(message), message);
      }
      const json = tryJson(res.stdout);
      if (cmd.output === "issues" && Array.isArray(json)) result.patches.push(...json.map(normalizePatch));
      if (cmd.output === "delete" && m.op === "delete") result.deleted.push(...deleteIds(m, view));
    }
    return result;
  }

  /** Reject a text edit whose base no longer matches what bd has. */
  private async checkBase(m: Extract<Mutation, { op: "text" }>): Promise<void> {
    const current = await this.loadOne(m.id);
    if (!current) throw new BackendError("not_found", `no bead ${m.id}`);
    if (current[m.field] !== m.base)
      throw new BackendError("conflict", `${m.id} ${m.field} was changed elsewhere; reload and edit again`, current);
  }

  /**
   * The embedded Dolt manifest changes on every write and never on reads, so
   * it is a precise change signal. (.beads/last-touched is not: bd show
   * touches it, and delete and dep changes do not.) Null when the database is
   * not embedded Dolt.
   */
  private async fingerprint(): Promise<string | null> {
    try {
      const meta = JSON.parse((await this.opts.runtime.readTextFile(`${this.beadsPath}/metadata.json`)) ?? "{}") as {
        dolt_database?: unknown;
      };
      if (typeof meta.dolt_database !== "string") return null;
      return await this.opts.runtime.readTextFile(
        `${this.beadsPath}/embeddeddolt/${meta.dolt_database}/.dolt/noms/manifest`,
      );
    } catch {
      return null;
    }
  }

  watch(onChange: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sawLastTouched = false;
    const fire = async () => {
      timer = undefined;
      const touched = sawLastTouched;
      sawLastTouched = false;
      const now = await this.fingerprint();
      if (now !== null ? now !== this.loadedFingerprint : touched) onChange();
    };
    const stop = this.opts.runtime.watch(this.beadsPath, (path) => {
      if (path === null || /(^|\/)last-touched$/.test(path)) sawLastTouched = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => void fire(), this.opts.debounceMs ?? 150);
    });
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      stop();
    };
  }
}
