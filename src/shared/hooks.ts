/**
 * Pure logic for hooks (config `hooks`): which hooks a status change triggers
 * and the exact command, environment and stdin each one runs with. Running
 * them is src/server/hooks.ts. Nothing here knows about any particular tracker.
 */
import { expandHome, fillTemplate, matchBead } from "./template.ts";
import type { Bead, Hook, Lane } from "./types.ts";

/** Named placeholders usable in `command` elements (regex groups {0}..{9} need `match`). */
export const HOOK_PLACEHOLDERS = [
  "id",
  "title",
  "status",
  "fromStatus",
  "lane",
  "fromLane",
  "laneName",
  "fromLaneName",
] as const;

export const DEFAULT_HOOK_TIMEOUT_MS = 30_000;

/** The first lane whose statuses contain `status`, if any. */
export function laneFor(status: string, lanes: readonly Lane[]): Lane | undefined {
  return lanes.find((l) => l.statuses.includes(status));
}

export function hookName(hook: Hook, index: number): string {
  return hook.name ?? `hooks[${index}]`;
}

/** What one hook run needs, fully resolved. Replaying it (a retry) repeats the exact same run. */
export interface ResolvedRun {
  /** Display name. */
  hook: string;
  beadId: string;
  argv: string[];
  env: Record<string, string>;
  /** The event JSON written to the command's stdin. */
  stdin: string;
  timeoutMs: number;
}

const inList = (list: readonly string[] | undefined, value: string): boolean =>
  list === undefined || list.includes(value);

/**
 * Resolve `hook` for a confirmed status change, or null when it does not
 * apply: not a real change (old status = new status), or a filter that does
 * not match. Every filter given must match. `match` is tested against the bead
 * as it is now.
 */
export function resolveHook(
  hook: Hook,
  index: number,
  before: Bead,
  after: Bead,
  lanes: readonly Lane[],
  home: string,
): ResolvedRun | null {
  if (hook.event !== "status-change" || before.status === after.status) return null;
  const fromLane = laneFor(before.status, lanes);
  const toLane = laneFor(after.status, lanes);
  if (hook.fromLane && !hook.fromLane.includes(fromLane?.key ?? "")) return null;
  if (hook.toLane && !hook.toLane.includes(toLane?.key ?? "")) return null;
  if (!inList(hook.fromStatus, before.status) || !inList(hook.toStatus, after.status)) return null;
  let groups: (string | undefined)[] = [];
  if (hook.match !== undefined) {
    const m = matchBead(after, hook.from ?? "id", hook.match);
    if (!m) return null;
    groups = m;
  }
  const from = { status: before.status, lane: fromLane?.key ?? "" };
  const to = { status: after.status, lane: toLane?.key ?? "" };
  const named: Record<string, string> = {
    id: after.id,
    title: after.title,
    status: to.status,
    fromStatus: from.status,
    lane: to.lane,
    fromLane: from.lane,
    laneName: toLane?.name ?? "",
    fromLaneName: fromLane?.name ?? "",
  };
  const argv = hook.command.map((arg) => fillTemplate(arg, groups, named));
  if (argv[0] !== undefined) argv[0] = expandHome(argv[0], home);
  return {
    hook: hookName(hook, index),
    beadId: after.id,
    argv,
    env: {
      ABACUS_EVENT: hook.event,
      ABACUS_BEAD_ID: after.id,
      ABACUS_STATUS: to.status,
      ABACUS_FROM_STATUS: from.status,
      ABACUS_LANE: to.lane,
      ABACUS_FROM_LANE: from.lane,
    },
    stdin: JSON.stringify({
      event: hook.event,
      id: after.id,
      from,
      to,
      bead: after,
      groups: groups.map((g) => g ?? ""),
    }),
    timeoutMs: hook.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS,
  };
}
