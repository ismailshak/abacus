export interface Lane {
  key: string;
  name: string;
  statuses: string[];
  write: string;
  sort: "priority" | "started" | "recent";
}

/**
 * The bead field a link rule tests: the id, external_ref, or one key of the bead's bd metadata
 * (`metadata.<key>`). A metadata value may be a string or an array of strings; each element is
 * tested on its own, so one rule can yield several links.
 */
export type LinkField = "id" | "external_ref" | `metadata.${string}`;

/** Card marker icons. Named for their shape, not for any host. */
export type LinkIcon = "link" | "pull-request";

export interface LinkRule {
  from: LinkField;
  match: string;
  url: string;
  label?: string;
  /**
   * Metadata rules only: mark cards whose bead has links from this rule. Rules with the same `from`
   * share one marker. `name` words the marker's tooltip ("2 PRs"); without it the tooltip says "links".
   */
  card?: { icon?: LinkIcon; name?: string };
}

/** A command run when a bead's status changes through abacus (config `hooks`; see docs/config.md). */
export interface Hook {
  /** Shown in toasts; defaults to `hooks[<index>]`. */
  name?: string;
  event: "status-change";
  /** Which bead field `match` tests; default "id". */
  from?: "id" | "external_ref";
  /** Regex on that field; no match skips the hook. Omitted: every bead. */
  match?: string;
  /** Lane keys (`board.lanes[].key`) of the old / new status. */
  fromLane?: string[];
  toLane?: string[];
  /** bd statuses, old / new. */
  fromStatus?: string[];
  toStatus?: string[];
  /** argv, no shell. Elements may use placeholders (src/shared/hooks.ts). */
  command: string[];
  /** Default 30000. */
  timeoutMs?: number;
}

export interface Config {
  $schema?: string;
  theme: string;
  colorScheme: "system" | "light" | "dark";
  me: string;
  /** Let you move someone else's bead into in_progress or closed, keeping their assignee, where bd would refuse it. */
  allowOthersBeadStatusChanges: boolean;
  beadsDir: string;
  port: number;
  board: {
    density: "comfortable" | "compact";
    doneWindowDays: number;
    showEpicCards: boolean;
    showEpicTags: boolean;
    showBuckets: boolean;
    showExternalRefs: boolean;
    showDeferred: boolean;
    lanes: Lane[];
  };
  /** The Big Picture's needs-attention drawer: its windows and thresholds, in calendar days. */
  attention: {
    /** Due soon lists beads due today up to this many days ahead. */
    dueSoonDays: number;
    /** Stale: a bead in one of activeStatuses idle this long. */
    staleActiveDays: number;
    /** Stale: any other bead (open, blocked) idle this long. */
    staleOpenDays: number;
    /** bd statuses that count as moving, so they go stale after staleActiveDays rather than staleOpenDays. */
    activeStatuses: string[];
    /** Label prefix that marks who a bead waits on ("waiting:" makes `waiting:sam`). "" turns waiting labels off. */
    waitingPrefix: string;
    /** Show the waiting-on feature: the drawer's Waiting on column and the waiting chips. The drawer has a switch for it. */
    showWaiting: boolean;
    /** Show the overdue count on the Dock icon (desktop app). */
    dockBadge: boolean;
  };
  /** The daily digest notification (desktop app). Absent: off. Read through digestSettings (src/server/digest.ts). */
  digest?: {
    /** Local time it fires, "HH:MM" (24-hour). */
    at: string;
    /** Cover the next workday instead of tomorrow (Friday's covers Saturday through Monday), and skip weekends. Default true. */
    workdaysOnly?: boolean;
    /** List overdue beads on a second line. Default true. */
    overdue?: boolean;
  };
  statusNames: Record<string, string>;
  priorities: string[];
  /** Where an epic's tag colour comes from: a hash of its title (without a tracker key) or of its id. */
  epics: { colorFrom: "title" | "id" };
  buckets: {
    /** Where a bead's bucket comes from: a label starting with prefix, or its id. */
    from: "label" | "id";
    /** Label mode: bucket label prefix ("" means no bucket labels). */
    prefix: string;
    /** Id mode: regex tested against the bead id; capture group 1 is the bucket. */
    match: string;
    names: Record<string, string>;
  };
  links: LinkRule[];
  hooks: Hook[];
}

/** A web font in a theme: `file` sits next to a local theme file, `src` is a URL. */
export interface ThemeFont {
  family: string;
  weight?: string | number;
  style?: "normal" | "italic" | "oblique";
  display?: "auto" | "block" | "swap" | "fallback" | "optional";
  file?: string;
  src?: string;
}

/** A theme file (themes/*.json, schemas/theme.schema.json). Server-side only: the UI gets /theme.css. */
export interface Theme {
  $schema?: string;
  name: string;
  /** A string is a stylesheet URL to @import. */
  fonts?: (string | ThemeFont)[];
  palette: Record<string, string>;
  tokens: Record<string, string>;
  dark?: Record<string, string>;
}

/** Payload of GET /api/config. */
export interface ConfigResponse {
  config: Config;
}

/** The attention keys Settings can change; `activeStatuses` and `waitingPrefix` are edited in config.json. */
export type SettingsAttentionKey = Exclude<keyof Config["attention"], "activeStatuses" | "waitingPrefix">;

/**
 * Body of PUT /api/config: the settings the settings modal owns, any subset. null resets a setting to its default,
 * which removes it from config.json; `digest: null` turns the digest off. Every other key is refused.
 */
export interface SettingsUpdate {
  theme?: string | null;
  colorScheme?: Config["colorScheme"] | null;
  me?: string | null;
  allowOthersBeadStatusChanges?: boolean | null;
  board?: { [K in Exclude<keyof Config["board"], "lanes">]?: Config["board"][K] | null };
  attention?: { [K in SettingsAttentionKey]?: Config["attention"][K] | null };
  digest?: { at?: string | null; workdaysOnly?: boolean | null; overdue?: boolean | null } | null;
  /** Per status; a status left out keeps its name. */
  statusNames?: Record<string, string | null>;
  priorities?: string[] | null;
  /** names replaces the whole map, as it does in config.json. */
  buckets?: { names?: Record<string, string> | null };
}

/** Payload of PUT /api/config. */
export interface SettingsResponse {
  config: Config;
  /** Saved settings that take effect only after a restart (dotted keys). Empty when everything applied live. */
  restart: string[];
}

/** Payload of POST /api/digest/test. */
export interface DigestTestResponse {
  /** Shown as a notification. False outside the desktop app, where nothing can show one. */
  delivered: boolean;
  title: string;
  body: string;
  /** Nothing is due or overdue, so the notification is a sample. */
  sample: boolean;
}

/** Payload of GET /api/themes. */
export interface ThemesResponse {
  /** `label` is the theme's display name (its `name` field), `name` the file it is chosen by. */
  themes: { name: string; label: string; source: "builtin" | "local" }[];
  /** The config's theme and colorScheme: what applies when the browser has no choice of its own. */
  defaultTheme: string;
  defaultScheme: Config["colorScheme"];
}

/** Payload of GET /api/health. */
export interface HealthResponse {
  ok: true;
  /** package.json's version. */
  version: string;
  /** The commit the server binary was built from, `-dirty` if the tree had changes; `dev` outside a build. */
  commit: string;
  /** `version - commit`, ready to show, e.g. `0.1.0 - 1096463`. */
  build: string;
}

// ── Beads data layer ────────────────────────────────────────────────────────
// Wire types for /api/beads, /api/statuses, /api/mutations and the /api/events
// WebSocket. Field names follow bd's own JSON (snake_case) so bd docs apply.

/** A link from one bead to another. Parent links are not listed here; see Bead.parent. */
export interface BeadDependency {
  /** The bead this one depends on. */
  depends_on_id: string;
  /** bd dependency type: "blocks", "related", "discovered-from", "supersedes", ... */
  type: string;
}

/**
 * One bead, normalized from `bd list --json`: absent text is "", absent
 * optional values are null, labels are sorted, dependencies are sorted and
 * exclude the parent link. Timestamps are ISO 8601 UTC with second precision.
 */
export interface Bead {
  id: string;
  title: string;
  description: string;
  design: string;
  acceptance_criteria: string;
  notes: string;
  status: string;
  /** 0 (highest) to 4. */
  priority: number;
  /** task, bug, feature, epic, chore, decision, ... */
  issue_type: string;
  assignee: string | null;
  owner: string | null;
  labels: string[];
  parent: string | null;
  dependencies: BeadDependency[];
  external_ref: string | null;
  /** bd's free-form metadata, as stored ({} when the bead has none). Abacus reads it only through link rules. */
  metadata: Record<string, unknown>;
  due_at: string | null;
  defer_until: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string;
  started_at: string | null;
  closed_at: string | null;
  close_reason: string | null;
  comment_count: number;
}

/** A valid bd status, from `bd statuses --json`. */
export interface StatusDef {
  name: string;
  /** active | wip | done | frozen (custom statuses without a category: "") */
  category: string;
  description: string;
  icon: string;
  custom: boolean;
}

export type TextField = "title" | "description" | "design" | "acceptance_criteria" | "notes";

/**
 * A change to beads. Every mutation is applied to the in-memory graph at once
 * (optimistic), then run against bd through one serial queue.
 */
export type Mutation =
  /**
   * Move to any valid status. in_progress claims (bd update --claim); closed
   * closes (bd close, with optional reason); leaving closed reopens first.
   * force: claim over another assignee, or close despite open children/blockers.
   */
  | { op: "status"; id: string; status: string; reason?: string; force?: boolean }
  | { op: "priority"; id: string; priority: number }
  /**
   * Replace a text field. `base` is the value the edit started from; if bd's
   * current value differs, the write is rejected with a "conflict" error.
   */
  | { op: "text"; id: string; field: TextField; value: string; base: string }
  /** Free text; "" clears. force: overwrite another actor's live claim. */
  | { op: "assignee"; id: string; assignee: string; force?: boolean }
  /** Local calendar date "YYYY-MM-DD", or null to clear. */
  | { op: "due"; id: string; date: string | null }
  /** Local calendar date "YYYY-MM-DD", or null to clear. */
  | { op: "defer"; id: string; date: string | null }
  /** Replace the bucket label (exactly one per bead; must start with buckets.prefix). Only when buckets.from is "label" with a prefix. */
  | { op: "bucket"; id: string; bucket: string }
  /** Add or remove free-form labels. Bucket labels are rejected here; use op "bucket". */
  | { op: "labels"; id: string; add?: string[]; remove?: string[] }
  /** id depends on dependsOn. type defaults to "blocks". */
  | { op: "dep-add"; id: string; dependsOn: string; type?: string }
  | { op: "dep-remove"; id: string; dependsOn: string }
  /** bd delete --force. withChildren also deletes every descendant (by parent). Cannot be undone. */
  | { op: "delete"; id: string; withChildren?: boolean };

export type MutationOp = Mutation["op"];

/** Body of POST /api/mutations. mutationId (optional) is echoed in events so a client can match its own changes. */
export type MutationRequest = Mutation & { mutationId?: string };

export type ApiErrorCode =
  /** Malformed or disallowed mutation (HTTP 400). Nothing was applied. */
  | "invalid"
  /** Unknown bead (HTTP 404). Nothing was applied. */
  | "not_found"
  /** A text edit's base no longer matches bd (HTTP 409). Rolled back; `current` holds bd's bead. */
  | "conflict"
  /** bd refused because someone else holds the bead (HTTP 409). Rolled back; retry with force. */
  | "claimed"
  /** bd refused to close because of open children or blockers (HTTP 409). Rolled back; retry with force. */
  | "blocked"
  /** bd failed (HTTP 502). Rolled back. */
  | "bd_failed"
  /** The graph has not loaded (HTTP 503), e.g. bd is missing or beadsDir is wrong. */
  | "unavailable";

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  /** For "conflict": the bead as bd has it now. */
  current?: Bead;
}

/** Response of POST /api/mutations, sent once bd has finished (or the mutation was rejected). */
export type MutationResponse = { ok: true; mutationId: string } | { ok: false; mutationId: string; error: ApiError };

/** Payload of GET /api/beads. */
export interface BeadsResponse {
  version: number;
  beads: Bead[];
}

/** When a label was last added to a bead, as reported by bd's audit events. */
export interface LabelAdd {
  label: string;
  /** ISO 8601 UTC. */
  at: string;
}

/** One comment on a bead, as bd reports it. */
export interface BeadComment {
  id: string;
  author: string;
  /** Markdown. */
  text: string;
  /** ISO 8601 UTC. */
  created_at: string;
}

/** Payload of GET /api/beads/:id/comments: oldest first. */
export interface CommentsResponse {
  comments: BeadComment[];
}

/**
 * Payload of GET /api/waiting: for every open bead carrying a `waiting:<name>` label, when each of those labels
 * was last added (bead id -> label -> ISO time). A label with no recorded event is left out; readers fall back
 * to the bead's updated_at.
 */
export interface WaitingResponse {
  since: Record<string, Record<string, string>>;
}

/** Payload of GET /api/statuses. */
export interface StatusesResponse {
  statuses: StatusDef[];
}

/** Why a diff happened. */
export type DiffCause =
  /** A mutation was accepted and applied in memory; bd has not run yet. */
  | { kind: "optimistic"; mutationId: string }
  /** bd finished a mutation; carries the values bd reported (e.g. updated_at). */
  | { kind: "confirmed"; mutationId: string }
  /** bd rejected a mutation; its optimistic change is undone. A "settled" event with the error follows. */
  | { kind: "rollback"; mutationId: string }
  /** The beads database changed outside this server (or a reload reconciled it). */
  | { kind: "refresh" };

/** Messages on the /api/events WebSocket (server to client only). */
export type ServerEvent =
  /** Replace all state. Sent on connect once loaded, and again after recovering from a load failure. */
  | { type: "snapshot"; version: number; beads: Bead[]; statuses: StatusDef[] }
  /** Incremental change. version is always the previous version + 1; on a gap, reconnect. */
  | { type: "diff"; version: number; upserted: Bead[]; removed: string[]; cause: DiffCause }
  /** A mutation finished. On failure, the rollback diff has already been sent. */
  | { type: "settled"; mutationId: string; ok: true }
  | { type: "settled"; mutationId: string; ok: false; error: ApiError }
  /** Loading from bd failed (ok: false) or recovered (ok: true). */
  | { type: "sync"; ok: boolean; error?: string }
  /** A hook finished. retryOf names the run a manual retry re-ran. */
  | HookEvent
  /** Settings were saved (PUT /api/config): the config now in effect. Theme defaults may have changed too. */
  | { type: "config"; config: Config };

/** Outcome of one hook run, sent to every client. */
export type HookEvent = { type: "hook"; runId: string; hook: string; beadId: string; retryOf?: string } & (
  | {
      ok: true;
      /** The last non-empty line of stdout (at most SUMMARY_CHARS), when the command printed one: what it did. */
      summary?: string;
    }
  | {
      ok: false;
      /** Exit code; -1 when killed by the timeout, or when the program could not be started. */
      code: number;
      timedOut: boolean;
      /** The last ~2 KB of stderr. */
      stderr: string;
      /** One line: "exited with code 1", "timed out after 30000 ms" or the spawn error. */
      message: string;
    }
);

/** Response of POST /api/hooks/:runId/retry: the retry is queued; its result arrives as a hook event with retryOf. */
export interface HookRetryResponse {
  ok: true;
  runId: string;
}
