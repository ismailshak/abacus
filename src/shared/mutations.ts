/**
 * Pure mutation logic shared by the server (optimistic apply, validation) and
 * the UI (which may apply the same change locally before the server echoes it).
 */
import { bucketsEditable, descendantIds, indexGraph, isBucketLabel } from "./graph.ts";
import type { ApiError, Bead, BeadDependency, Config, Mutation, MutationRequest, TextField } from "./types.ts";

export const TEXT_FIELDS: readonly TextField[] = ["title", "description", "design", "acceptance_criteria", "notes"];

export interface MutationContext {
  /** Valid status names (from bd statuses). Empty skips the check. */
  statuses: readonly string[];
  /** Bucket config (buckets.from, prefix, match). */
  buckets: Config["buckets"];
  /** Assignee shown optimistically on claim before bd reports the real one ("" leaves it unchanged). */
  me: string;
  /** Current time as ISO 8601 UTC, second precision. */
  now: () => string;
}

/** ISO 8601 UTC with second precision, as bd writes timestamps. */
export function isoSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" (local calendar date) -> local midnight as ISO UTC, which is what bd stores for --due/--defer. */
export function localDateToIso(date: string): string {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`not a YYYY-MM-DD date: ${date}`);
  return isoSeconds(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function isValidDate(date: string): boolean {
  const m = DATE_RE.exec(date);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

/** Labels go through bd's comma-separated flags, so no commas or whitespace. */
const LABEL_RE = /^[^\s,]+$/;
const DEP_TYPE_RE = /^[a-z][a-z-]*$/;

const invalid = (message: string): ApiError => ({ code: "invalid", message });

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown): v is string => typeof v === "string";
const optBool = (v: unknown): boolean => v === undefined || typeof v === "boolean";
const optStr = (v: unknown): boolean => v === undefined || typeof v === "string";
const strList = (v: unknown): v is string[] => Array.isArray(v) && v.every(str);
const dateOrNull = (v: unknown): boolean => v === null || (str(v) && isValidDate(v));

/** Check the shape of an untrusted request body. Returns the typed request or an error message. */
export function parseMutation(body: unknown): MutationRequest | ApiError {
  if (!isObject(body)) return invalid("body must be a JSON object");
  if (
    !optStr(body.mutationId) ||
    (str(body.mutationId) && (body.mutationId.length === 0 || body.mutationId.length > 200))
  )
    return invalid("mutationId must be a non-empty string");
  if (!str(body.id) || body.id.length === 0) return invalid("id is required");
  const ok = (cond: boolean, message: string): MutationRequest | ApiError =>
    cond ? (body as MutationRequest) : invalid(message);
  switch (body.op) {
    case "status":
      return ok(
        str(body.status) && optStr(body.reason) && optBool(body.force),
        "status needs status (string), optional reason (string) and force (boolean)",
      );
    case "priority":
      return ok(
        Number.isInteger(body.priority) && (body.priority as number) >= 0 && (body.priority as number) <= 4,
        "priority must be an integer 0-4",
      );
    case "text":
      return ok(
        TEXT_FIELDS.includes(body.field as TextField) && str(body.value) && str(body.base),
        `text needs field (${TEXT_FIELDS.join(", ")}), value and base (strings)`,
      );
    case "assignee":
      return ok(str(body.assignee) && optBool(body.force), "assignee needs assignee (string) and optional force");
    case "due":
    case "defer":
      return ok(dateOrNull(body.date), `${body.op} needs date: "YYYY-MM-DD" or null`);
    case "bucket":
      return ok(str(body.bucket), "bucket needs bucket (string)");
    case "labels":
      return ok(
        (body.add === undefined || strList(body.add)) && (body.remove === undefined || strList(body.remove)),
        "labels needs add and/or remove (string arrays)",
      );
    case "dep-add":
      return ok(str(body.dependsOn) && optStr(body.type), "dep-add needs dependsOn (string) and optional type");
    case "dep-remove":
      return ok(str(body.dependsOn), "dep-remove needs dependsOn (string)");
    case "delete":
      return ok(optBool(body.withChildren), "delete takes optional withChildren (boolean)");
    default:
      return invalid(`unknown op: ${String(body.op)}`);
  }
}

/** Check a well-formed mutation against the current beads. Returns null when it may be applied. */
export function checkMutation(m: Mutation, beads: ReadonlyMap<string, Bead>, ctx: MutationContext): ApiError | null {
  const bead = beads.get(m.id);
  if (!bead) return { code: "not_found", message: `no bead ${m.id}` };
  switch (m.op) {
    case "status":
      if (ctx.statuses.length > 0 && !ctx.statuses.includes(m.status))
        return invalid(`unknown status "${m.status}" (valid: ${ctx.statuses.join(", ")})`);
      return null;
    case "text":
      if (m.field === "title" && m.value.trim() === "") return invalid("title cannot be empty");
      if (bead[m.field] !== m.base)
        return {
          code: "conflict",
          message: `${m.id} ${m.field} was changed elsewhere; reload and edit again`,
          current: bead,
        };
      return null;
    case "assignee":
      if (/[\r\n]/.test(m.assignee)) return invalid("assignee must be one line");
      return null;
    case "bucket":
      if (ctx.buckets.from === "id") return invalid("buckets come from the bead id and can't be changed");
      if (!bucketsEditable(ctx.buckets)) return invalid("no bucket prefix is configured");
      if (!isBucketLabel(m.bucket, ctx.buckets) || m.bucket.length === ctx.buckets.prefix.length)
        return invalid(`bucket must start with "${ctx.buckets.prefix}"`);
      if (!LABEL_RE.test(m.bucket)) return invalid("labels cannot contain commas or whitespace");
      return null;
    case "labels": {
      const all = [...(m.add ?? []), ...(m.remove ?? [])];
      if (all.length === 0) return invalid("labels needs at least one label to add or remove");
      if (all.some((l) => !LABEL_RE.test(l))) return invalid("labels cannot be empty or contain commas or whitespace");
      if (all.some((l) => isBucketLabel(l, ctx.buckets)))
        return invalid(`"${ctx.buckets.prefix}" labels are buckets; change them with op "bucket"`);
      return null;
    }
    case "dep-add":
      if (m.dependsOn === m.id) return invalid("a bead cannot depend on itself");
      if (!beads.has(m.dependsOn)) return { code: "not_found", message: `no bead ${m.dependsOn}` };
      if (m.type !== undefined && (!DEP_TYPE_RE.test(m.type) || m.type === "parent-child"))
        return invalid(`invalid dependency type "${m.type}"`);
      return null;
    case "dep-remove":
      if (!bead.dependencies.some((d) => d.depends_on_id === m.dependsOn))
        return invalid(`${m.id} does not depend on ${m.dependsOn}`);
      return null;
    default:
      return null;
  }
}

/** The ids a delete mutation removes, the root first. */
export function deleteIds(m: Extract<Mutation, { op: "delete" }>, beads: ReadonlyMap<string, Bead>): string[] {
  if (!m.withChildren) return [m.id];
  return [m.id, ...descendantIds(m.id, indexGraph(beads.values()).children)];
}

const sortLabels = (labels: Iterable<string>): string[] => [...new Set(labels)].sort();

export function sortDependencies(deps: BeadDependency[]): BeadDependency[] {
  return [...deps].sort((a, b) => a.depends_on_id.localeCompare(b.depends_on_id) || a.type.localeCompare(b.type));
}

/** The reason recorded when a bead is closed without one. It means "none given", not a real reason. */
export const DEFAULT_CLOSE_REASON = "Closed";

/**
 * Apply a checked mutation to `beads` in place. Changed beads are replaced
 * with new objects (bead objects are never mutated), so callers can compare by
 * identity. Server-assigned values (updated_at, the real claim assignee) are
 * left for bd to report.
 */
export function applyMutation(beads: Map<string, Bead>, m: Mutation, ctx: MutationContext): void {
  const bead = beads.get(m.id);
  if (!bead) return;
  const set = (patch: Partial<Bead>) => beads.set(m.id, { ...bead, ...patch });
  switch (m.op) {
    case "status": {
      const patch: Partial<Bead> = { status: m.status };
      if (m.status === "closed") {
        if (bead.status !== "closed") patch.closed_at = ctx.now();
        patch.close_reason = m.reason ?? DEFAULT_CLOSE_REASON;
      } else {
        patch.closed_at = null;
        patch.close_reason = null;
      }
      if (m.status === "in_progress") {
        if (ctx.me && (!bead.assignee || m.force)) patch.assignee = ctx.me;
        patch.started_at = bead.started_at ?? ctx.now();
      }
      set(patch);
      return;
    }
    case "priority":
      set({ priority: m.priority });
      return;
    case "text":
      set({ [m.field]: m.value });
      return;
    case "assignee":
      set({ assignee: m.assignee === "" ? null : m.assignee });
      return;
    case "due":
      set({ due_at: m.date === null ? null : localDateToIso(m.date) });
      return;
    case "defer":
      set({ defer_until: m.date === null ? null : localDateToIso(m.date) });
      return;
    case "bucket":
      set({ labels: sortLabels([...bead.labels.filter((l) => !isBucketLabel(l, ctx.buckets)), m.bucket]) });
      return;
    case "labels": {
      const remove = new Set(m.remove ?? []);
      set({ labels: sortLabels([...bead.labels.filter((l) => !remove.has(l)), ...(m.add ?? [])]) });
      return;
    }
    case "dep-add": {
      const others = bead.dependencies.filter((d) => d.depends_on_id !== m.dependsOn);
      set({ dependencies: sortDependencies([...others, { depends_on_id: m.dependsOn, type: m.type ?? "blocks" }]) });
      return;
    }
    case "dep-remove":
      set({ dependencies: bead.dependencies.filter((d) => d.depends_on_id !== m.dependsOn) });
      return;
    case "delete": {
      const gone = new Set(deleteIds(m, beads));
      for (const id of gone) beads.delete(id);
      for (const [id, b] of beads) {
        const orphaned = b.parent !== null && gone.has(b.parent);
        const unlinked = b.dependencies.some((d) => gone.has(d.depends_on_id));
        if (!orphaned && !unlinked) continue;
        beads.set(id, {
          ...b,
          parent: orphaned ? null : b.parent,
          dependencies: unlinked ? b.dependencies.filter((d) => !gone.has(d.depends_on_id)) : b.dependencies,
        });
      }
      return;
    }
  }
}
