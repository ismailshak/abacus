import type { UpgradeWebSocket } from "hono/ws";
import type { BeadsBackend, WriteResult } from "../../src/server/beads/backend.ts";
import type { Runtime, SpawnOptions, SpawnResult } from "../../src/server/runtime.ts";
import type { Bead, BeadComment, Config, LabelAdd, Mutation, StatusDef } from "../../src/shared/types.ts";

/** Label-mode bucket config: labels starting "b-". */
export const LABEL_BUCKETS: Config["buckets"] = { from: "label", prefix: "b-", match: "^(.+)-[^-]+$", names: {} };
/** Id-mode bucket config with the default match. */
export const ID_BUCKETS: Config["buckets"] = {
  from: "id",
  prefix: "b-",
  match: "^(.+)-[^-]+$",
  names: { transit: "Transit" },
};

/** A Runtime whose spawn/watch fail loudly unless overridden. */
export function fakeRuntime(overrides: Partial<Runtime> = {}): Runtime {
  const noUpgrade = (() => async () =>
    new Response("upgrade required", { status: 426 })) as unknown as UpgradeWebSocket;
  return {
    env: () => undefined,
    homeDir: () => "/h",
    readTextFile: async () => null,
    readFile: async () => null,
    writeTextFile: async () => {
      throw new Error("writeTextFile not expected in this test");
    },
    listDir: async () => [],
    staticAsset: async () => null,
    spawn: async () => {
      throw new Error("spawn not expected in this test");
    },
    watch: () => () => undefined,
    upgradeWebSocket: noUpgrade,
    ...overrides,
  };
}

export function bead(id: string, over: Partial<Bead> = {}): Bead {
  return {
    id,
    title: id,
    description: "",
    design: "",
    acceptance_criteria: "",
    notes: "",
    status: "open",
    priority: 2,
    issue_type: "task",
    assignee: null,
    owner: null,
    labels: ["b-work"],
    parent: null,
    dependencies: [],
    external_ref: null,
    metadata: {},
    due_at: null,
    defer_until: null,
    created_at: "2026-01-01T00:00:00Z",
    created_by: null,
    updated_at: "2026-01-01T00:00:00Z",
    started_at: null,
    closed_at: null,
    close_reason: null,
    comment_count: 0,
    ...over,
  };
}

export const STATUSES: StatusDef[] = ["open", "in_progress", "blocked", "deferred", "closed", "review"].map((name) => ({
  name,
  category: "",
  description: "",
  icon: "",
  custom: name === "review",
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * In-memory backend. `beads` is the storage truth. Writes are held until the
 * test settles them (hold = true) or run at once.
 */
export class FakeBackend implements BeadsBackend {
  beads: Map<string, Bead>;
  statuses = STATUSES;
  loads = 0;
  failLoad: Error | null = null;
  writes: Mutation[] = [];
  hold = false;
  held: { m: Mutation; done: Deferred<WriteResult> }[] = [];
  /** Called for each write when not held; default applies a simple version of the change and bumps updated_at. */
  onWrite: (m: Mutation) => WriteResult = (m) => this.defaultWrite(m);
  private changed: (() => void) | undefined;

  constructor(beads: Bead[]) {
    this.beads = new Map(beads.map((b) => [b.id, b]));
  }

  async loadAll(): Promise<Bead[]> {
    this.loads++;
    if (this.failLoad) throw this.failLoad;
    return [...this.beads.values()];
  }

  async loadStatuses(): Promise<StatusDef[]> {
    if (this.failLoad) throw this.failLoad;
    return this.statuses;
  }

  async loadOne(id: string): Promise<Bead | null> {
    return this.beads.get(id) ?? null;
  }

  /** Label adds per bead id, for loadLabelAdds. */
  labelAdds = new Map<string, LabelAdd[]>();
  labelAddLoads: string[] = [];

  async loadLabelAdds(id: string): Promise<LabelAdd[]> {
    this.labelAddLoads.push(id);
    return this.labelAdds.get(id) ?? [];
  }

  /** Comments per bead id, for loadComments. */
  comments = new Map<string, BeadComment[]>();
  failComments: Error | null = null;

  async loadComments(id: string): Promise<BeadComment[]> {
    if (this.failComments) throw this.failComments;
    return this.comments.get(id) ?? [];
  }

  async write(m: Mutation): Promise<WriteResult> {
    this.writes.push(m);
    if (this.hold) {
      const done = deferred<WriteResult>();
      this.held.push({ m, done });
      return done.promise;
    }
    return this.onWrite(m);
  }

  watch(onChange: () => void): () => void {
    this.changed = onChange;
    return () => (this.changed = undefined);
  }

  /** Simulate the file watcher firing. */
  touch(): void {
    this.changed?.();
  }

  private defaultWrite(m: Mutation): WriteResult {
    const b = this.beads.get(m.id);
    if (!b) return { patches: [], deleted: [] };
    const patch: Partial<Bead> & { id: string } = { id: m.id, updated_at: "2026-02-02T00:00:00Z" };
    if (m.op === "priority") patch.priority = m.priority;
    if (m.op === "text") patch[m.field] = m.value;
    this.beads.set(m.id, { ...b, ...patch });
    return { patches: [patch], deleted: [] };
  }
}

export interface SpawnCall {
  cmd: string[];
  opts: SpawnOptions;
}

/**
 * A Runtime.spawn that records each call and answers from `reply` (default: exit 0).
 * `reply` may be async to simulate a slow program, or throw to simulate a program that cannot start.
 */
export function recordingSpawn(reply: (call: SpawnCall) => SpawnResult | Promise<SpawnResult> = () => OK) {
  const calls: SpawnCall[] = [];
  const spawn: Runtime["spawn"] = async (cmd, opts) => {
    const call = { cmd, opts };
    calls.push(call);
    return reply(call);
  };
  return { calls, spawn };
}

export const OK: SpawnResult = { code: 0, stdout: "", stderr: "" };
