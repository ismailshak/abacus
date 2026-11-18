/**
 * Normalization of bd's JSON output (checked against bd 1.3.4). bd omits empty
 * fields, mixes the parent link into `dependencies`, and reports write results
 * without dependencies or counts; everything here turns that into the stable
 * Bead shape in src/shared/types.ts.
 */
import { sortDependencies } from "../../shared/mutations.ts";
import type { Bead, BeadComment, LabelAdd, StatusDef } from "../../shared/types.ts";

/** Every key bd 1.3.4 is known to emit on an issue. The fixture test fails when bd adds or renames one. */
export const KNOWN_KEYS: ReadonlySet<string> = new Set([
  "id",
  "title",
  "description",
  "design",
  "acceptance_criteria",
  "notes",
  "status",
  "priority",
  "issue_type",
  "assignee",
  "owner",
  "created_at",
  "created_by",
  "updated_at",
  "started_at",
  "closed_at",
  "close_reason",
  "due_at",
  "defer_until",
  "external_ref",
  "metadata",
  "labels",
  "dependencies",
  "dependency_count",
  "dependent_count",
  "comment_count",
  "parent",
  "lease_expires_at",
  "heartbeat_at",
]);

/** Bead fields bd leaves out of `bd update/close/reopen --json`; keep the previous values for these. */
export const NOT_IN_WRITE_OUTPUT = ["parent", "dependencies", "comment_count"] as const;

type Raw = Record<string, unknown>;

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const nullable = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Strip fractional seconds so timestamps compare equal across bd commands (create reports microseconds). */
function timestamp(v: unknown): string | null {
  const s = nullable(v);
  return s === null ? null : s.replace(/\.\d+Z$/, "Z");
}

function isRaw(v: unknown): v is Raw {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** One issue from `bd list --json` (or a write's output) as a Bead. Throws on a record without an id. */
export function normalizeBead(raw: unknown): Bead {
  if (!isRaw(raw) || typeof raw.id !== "string") throw new Error("bd returned an issue without an id");
  const deps = Array.isArray(raw.dependencies) ? raw.dependencies.filter(isRaw) : [];
  const parentDep = deps.find((d) => d.type === "parent-child");
  const labels = Array.isArray(raw.labels) ? raw.labels.filter((l): l is string => typeof l === "string") : [];
  return {
    id: raw.id,
    title: text(raw.title),
    description: text(raw.description),
    design: text(raw.design),
    acceptance_criteria: text(raw.acceptance_criteria),
    notes: text(raw.notes),
    status: text(raw.status) || "open",
    priority: typeof raw.priority === "number" ? raw.priority : 2,
    issue_type: text(raw.issue_type) || "task",
    assignee: nullable(raw.assignee),
    owner: nullable(raw.owner),
    labels: [...new Set(labels)].sort(),
    parent: nullable(raw.parent) ?? nullable(parentDep?.depends_on_id),
    dependencies: sortDependencies(
      deps
        .filter((d) => d.type !== "parent-child" && typeof d.depends_on_id === "string")
        .map((d) => ({ depends_on_id: d.depends_on_id as string, type: text(d.type) || "blocks" })),
    ),
    external_ref: nullable(raw.external_ref),
    metadata: isRaw(raw.metadata) ? raw.metadata : {},
    due_at: timestamp(raw.due_at),
    defer_until: timestamp(raw.defer_until),
    created_at: timestamp(raw.created_at) ?? "",
    created_by: nullable(raw.created_by),
    updated_at: timestamp(raw.updated_at) ?? "",
    started_at: timestamp(raw.started_at),
    closed_at: timestamp(raw.closed_at),
    close_reason: nullable(raw.close_reason),
    comment_count: typeof raw.comment_count === "number" ? raw.comment_count : 0,
  };
}

/** A write's output record as a patch: everything except the fields bd leaves out of write output. */
export function normalizePatch(raw: unknown): Partial<Bead> & { id: string } {
  const patch: Partial<Bead> & { id: string } = normalizeBead(raw);
  for (const key of NOT_IN_WRITE_OUTPUT) delete patch[key];
  return patch;
}

/** Output of `bd list --json`: an array of issues. */
export function normalizeList(raw: unknown): Bead[] {
  if (!Array.isArray(raw)) throw new Error("bd list did not return a JSON array");
  return raw.map(normalizeBead);
}

/** Output of `bd statuses --json`: built-in then custom statuses. */
/**
 * `bd history <id> --events --json` (bd 1.3.4): an array of audit events. A label add is
 * `{ event_type: "label_added", comment: "Added label: <label>", created_at }`; the label is only in the comment.
 * Anything else is skipped.
 */
export function normalizeLabelAdds(raw: unknown): LabelAdd[] {
  if (!Array.isArray(raw)) return [];
  const out: LabelAdd[] = [];
  for (const e of raw as Record<string, unknown>[]) {
    if (e?.["event_type"] !== "label_added") continue;
    const m = /^Added label: (.+)$/.exec(typeof e["comment"] === "string" ? e["comment"].trim() : "");
    const at = typeof e["created_at"] === "string" ? e["created_at"] : "";
    if (m?.[1] && !Number.isNaN(Date.parse(at))) out.push({ label: m[1], at });
  }
  return out;
}

/** `bd comments <id> --json`: an array of comments. Entries without text or a usable time are skipped; oldest first. */
export function normalizeComments(raw: unknown): BeadComment[] {
  if (!Array.isArray(raw)) return [];
  const out: BeadComment[] = [];
  for (const [i, c] of (raw as Record<string, unknown>[]).entries()) {
    if (!isRaw(c) || typeof c["text"] !== "string") continue;
    const at = typeof c["created_at"] === "string" ? c["created_at"] : "";
    if (Number.isNaN(Date.parse(at))) continue;
    out.push({
      id: typeof c["id"] === "string" && c["id"] !== "" ? c["id"] : `${at}#${i}`,
      author: typeof c["author"] === "string" ? c["author"] : "",
      text: c["text"],
      created_at: at,
    });
  }
  return out.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

export function normalizeStatuses(raw: unknown): StatusDef[] {
  if (!isRaw(raw)) throw new Error("bd statuses did not return a JSON object");
  const one = (s: unknown, custom: boolean): StatusDef | null =>
    isRaw(s) && typeof s.name === "string"
      ? { name: s.name, category: text(s.category), description: text(s.description), icon: text(s.icon), custom }
      : null;
  const list = (v: unknown, custom: boolean) =>
    (Array.isArray(v) ? v : []).map((s) => one(s, custom)).filter((s): s is StatusDef => s !== null);
  return [...list(raw.built_in_statuses, false), ...list(raw.custom_statuses, true)];
}

/** Parse stdout as JSON, or undefined when it is not JSON. */
export function tryJson(stdout: string): unknown {
  const trimmed = stdout.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/**
 * The human message of a failed bd command. With --json, bd 1.3.4 prints
 * `{"error": "...", "failed": [{"id", "error"}]}` on stderr (after a text
 * line) for per-issue failures, and plain text on stderr otherwise. Prefer
 * the per-issue error, then the text, then the exit code.
 */
export function bdErrorMessage(res: { code: number; stdout: string; stderr: string }): string {
  const lines = res.stderr
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l);
  for (const candidate of [res.stdout, ...lines.filter((l) => l.startsWith("{"))]) {
    const json = tryJson(candidate);
    if (!isRaw(json)) continue;
    const failed = Array.isArray(json.failed) ? json.failed.filter(isRaw) : [];
    const first = failed.map((f) => text(f.error)).find((e) => e);
    if (first) return first;
    if (text(json.error)) return text(json.error);
  }
  const prose = lines.filter((l) => !l.startsWith("{") && !/^warning:/i.test(l)).join("\n");
  if (prose) return prose.replace(/^error:\s*/i, "");
  return res.code === -1 ? "bd timed out" : `bd exited with code ${res.code}`;
}
