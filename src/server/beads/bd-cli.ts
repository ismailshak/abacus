/**
 * BeadsBackend over the bd CLI: reads with `bd list --json`, writes with
 * `bd update/close/reopen/dep/delete --json`, and watches the .beads directory.
 * Every bd call is an argument array (never a shell string) through Runtime.spawn.
 */
import { deleteIds } from "../../shared/mutations.ts";
import { isBucketLabel, openBlockers } from "../../shared/graph.ts";
import type { Bead, BeadComment, Config, LabelAdd, Mutation, StatusDef, TextField } from "../../shared/types.ts";
import type { Runtime, SpawnResult } from "../runtime.ts";
import { BackendError, type BeadsBackend, type WriteResult } from "./backend.ts";
import {
  bdErrorMessage,
  normalizeComments,
  normalizeLabelAdds,
  normalizeList,
  normalizePatch,
  normalizeStatuses,
  tryJson,
} from "./bd-json.ts";

const TEXT_FLAGS: Record<TextField, string> = {
  title: "--title",
  description: "--description",
  design: "--design",
  acceptance_criteria: "--acceptance",
  notes: "--notes",
};

/**
 * One bd invocation. `output` says how to read its stdout. `undo` is the
 * command that reverses it, for a multi-step write whose later step fails.
 */
export interface BdCommand {
  args: string[];
  output: "issues" | "none" | "delete";
  undo?: string[];
}

const update = (id: string, ...flags: string[]): BdCommand => ({
  args: ["update", id, ...flags, "--json"],
  output: "issues",
});

/** An update that `undoFlags` reverses. */
const undoable = (id: string, flags: string[], undoFlags: string[]): BdCommand => ({
  ...update(id, ...flags),
  undo: ["update", id, ...undoFlags, "--json"],
});

/** How status moves treat someone else's bead (config `me` and `allowOthersBeadStatusChanges`). */
export interface ClaimOptions {
  me: string;
  allowOthersBeadStatusChanges: boolean;
}

const NATIVE_CLAIMS: ClaimOptions = { me: "", allowOthersBeadStatusChanges: false };

/**
 * Status moves. bd's `--claim` only takes an `open` bead that is unassigned
 * (or assigned to the caller), so a claim from any other status first sets
 * the status to open, and a forced claim first clears the assignee. With
 * `allowOthersBeadStatusChanges`, an unforced move of a bead assigned to anyone but
 * `me` keeps their assignee: into in_progress it is a plain status update, and
 * into closed it is a forced close (bd close refuses their bead otherwise).
 * Moves to other statuses never check the assignee. Every step before
 * the last carries an undo, so a refused claim leaves the bead as it was.
 */
function planStatus(
  m: Extract<Mutation, { op: "status" }>,
  bead: Bead | undefined,
  view: ReadonlyMap<string, Bead>,
  claims: ClaimOptions,
): BdCommand[] {
  const from = bead?.status ?? "open";
  const othersBead = claims.allowOthersBeadStatusChanges && !m.force && !!bead?.assignee && bead.assignee !== claims.me;
  if (m.status === "closed") {
    if (from === "closed") return [];
    let force = m.force === true;
    if (othersBead && bead) {
      // bd close refuses someone else's bead unless forced, and --force would also skip its open blocker and
      // children checks. With open ones, a plain status update keeps those checks and refuses with bd's reason.
      const openChild = [...view.values()].some((b) => b.parent === bead.id && b.status !== "closed");
      if (openChild || openBlockers(bead, view).length > 0) return [update(m.id, "--status=closed")];
      force = true;
    }
    const flags = [...(m.reason ? [`--reason=${m.reason}`] : []), ...(force ? ["--force"] : [])];
    return [{ args: ["close", m.id, ...flags, "--json"], output: "issues" }];
  }
  const steps: BdCommand[] = [];
  let status = from;
  if (from === "closed") {
    const reason = bead?.close_reason ? [`--reason=${bead.close_reason}`] : [];
    steps.push({
      args: ["reopen", m.id, "--json"],
      output: "issues",
      undo: ["close", m.id, ...reason, "--force", "--json"],
    });
    status = "open";
  }
  if (m.status !== "in_progress") {
    if (status !== m.status) steps.push(update(m.id, `--status=${m.status}`));
    return steps;
  }
  // Already in progress: nothing to do unless taking it over.
  if (status === "in_progress" && !m.force) return steps;
  if (othersBead) {
    steps.push(update(m.id, "--status=in_progress"));
    return steps;
  }
  if (status !== "open") steps.push(undoable(m.id, ["--status=open"], [`--status=${status}`]));
  // --claim refuses a bead assigned to someone else even with --force; clear the assignee first.
  if (m.force && bead?.assignee)
    steps.push(undoable(m.id, ["--assignee=", "--force"], [`--assignee=${bead.assignee}`, "--force"]));
  steps.push(update(m.id, "--claim"));
  return steps;
}

/**
 * The bd commands for a mutation, in order. Pure; `view` is the graph the
 * mutation was checked against. Values always use the --flag=value form so a
 * value starting with "-" is never read as a flag.
 */
export function planCommands(
  m: Mutation,
  view: ReadonlyMap<string, Bead>,
  buckets: Config["buckets"],
  claims: ClaimOptions = NATIVE_CLAIMS,
): BdCommand[] {
  const bead = view.get(m.id);
  switch (m.op) {
    case "status":
      return planStatus(m, bead, view, claims);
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
      const others = (bead?.labels ?? []).filter((l) => isBucketLabel(l, buckets) && l !== m.bucket);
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
  /** Bucket config (config buckets). */
  buckets: Config["buckets"];
  /** Moves into in_progress; default: always claim, as bd does. */
  claims?: ClaimOptions;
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

  /** Config `me` or `allowOthersBeadStatusChanges` changed (a settings save). Writes from now on use them. */
  setClaims(claims: ClaimOptions): void {
    this.opts.claims = claims;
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

  /**
   * What would keep the board from ever loading, one user-facing line each: no `.beads` in beadsDir, or no bd to
   * run. Empty when both are fine. A failed load is retried, but neither of these fixes itself, so the desktop app
   * checks them before it starts and shows them instead of a board that never fills.
   */
  async check(): Promise<string[]> {
    const { runtime, beadsDir } = this.opts;
    const problems: string[] = [];
    let entries: string[];
    try {
      entries = await runtime.listDir(beadsDir);
    } catch (e) {
      entries = [];
      problems.push(`cannot read ${beadsDir}: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (problems.length === 0 && !entries.includes(".beads"))
      problems.push(`${beadsDir} has no .beads directory; beadsDir must be the directory that holds .beads`);
    try {
      // Not in beadsDir: it may not exist, and then the spawn would fail as if bd were missing.
      const res = await runtime.spawn([this.bin, "--version"], { cwd: runtime.homeDir(), timeoutMs: 10_000 });
      if (res.code !== 0) problems.push(`${this.bin} --version failed: ${bdErrorMessage(res)}`);
    } catch (e) {
      problems.push(
        `cannot run ${this.bin} (${e instanceof Error ? e.message : String(e)}). Install bd, or set ABACUS_BD to its ` +
          `full path. PATH is ${runtime.env("PATH") ?? "(unset)"}`,
      );
    }
    return problems;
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

  /** `bd history --events`: each label add is a `label_added` event whose comment reads "Added label: <label>". */
  async loadLabelAdds(id: string): Promise<LabelAdd[]> {
    return normalizeLabelAdds(await this.read(["history", id, "--events", "--json"]));
  }

  async loadComments(id: string): Promise<BeadComment[]> {
    return normalizeComments(await this.read(["comments", id, "--json"]));
  }

  async write(m: Mutation, view: ReadonlyMap<string, Bead>): Promise<WriteResult> {
    if (m.op === "text") await this.checkBase(m);
    const commands = planCommands(m, view, this.opts.buckets, this.opts.claims);
    const result: WriteResult = { patches: [], deleted: [] };
    const done: BdCommand[] = [];
    for (const cmd of commands) {
      const res = await this.run(cmd.args);
      if (res.code !== 0) {
        const message = bdErrorMessage(res);
        const undoFailed = await this.undo(done);
        throw new BackendError(
          refusalCode(message),
          undoFailed ? `${message} (and undoing the earlier steps failed: ${undoFailed})` : message,
        );
      }
      done.push(cmd);
      const json = tryJson(res.stdout);
      if (cmd.output === "issues" && Array.isArray(json)) result.patches.push(...json.map(normalizePatch));
      if (cmd.output === "delete" && m.op === "delete") result.deleted.push(...deleteIds(m, view));
    }
    return result;
  }

  /** Reverse completed steps, last first. Returns the first failure's message, or null. */
  private async undo(done: readonly BdCommand[]): Promise<string | null> {
    let failure: string | null = null;
    for (const cmd of [...done].reverse()) {
      if (!cmd.undo) continue;
      try {
        const res = await this.run(cmd.undo);
        if (res.code !== 0) failure ??= bdErrorMessage(res);
      } catch (e) {
        failure ??= e instanceof Error ? e.message : String(e);
      }
    }
    return failure;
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
