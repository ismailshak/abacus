/**
 * The in-memory bead graph the API serves. It loads once from a BeadsBackend,
 * applies mutations optimistically, runs every write and reload through one
 * serial queue, and broadcasts only real changes to subscribers.
 *
 * State model: `confirmed` is what storage last reported; `pending` holds
 * accepted mutations whose write has not finished; the served `view` is
 * pending applied over confirmed. Every change recomputes the view and diffs
 * it against the previous one, so our own writes produce no flicker and no
 * duplicate events when the file watcher's reload comes back with the same data.
 */
import { isWaitingLabel } from "../../shared/waiting.ts";
import { applyMutation, checkMutation, isoSeconds, type MutationContext } from "../../shared/mutations.ts";
import type {
  ApiError,
  Bead,
  BeadComment,
  BeadsResponse,
  Config,
  DiffCause,
  Mutation,
  MutationRequest,
  MutationResponse,
  ServerEvent,
  StatusDef,
  WaitingResponse,
} from "../../shared/types.ts";
import { BackendError, type BeadsBackend, type WriteResult } from "./backend.ts";

/** Runs async tasks one at a time, in order. A failing task does not stop the queue. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => undefined);
    return result;
  }

  /** Resolves once every task queued so far has finished. */
  idle(): Promise<void> {
    return this.tail.then(() => undefined);
  }
}

export interface StoreOptions {
  backend: BeadsBackend;
  /** Bucket config (config buckets). */
  buckets: Config["buckets"];
  /** Label prefix that marks who a bead waits on (config attention.waitingPrefix); "" means no waiting labels. */
  waitingPrefix: string;
  /** Shown as the assignee while a claim is in flight (config me); "" leaves the assignee alone. */
  me: string;
  /** First retry delay after a failed load; doubles up to retryMaxMs. */
  retryMs?: number;
  retryMaxMs?: number;
  log?: (message: string) => void;
  /**
   * Called once per mutation after bd confirmed the write (never for an optimistic apply, a rollback or a refresh).
   * `before` is the bead as the view had it when the mutation was accepted, `after` as bd now has it; either is
   * undefined when the bead did not exist then (or no longer does). Runs synchronously and must not throw or
   * block: a throw is logged and ignored. Hooks hang off this (src/server/hooks.ts).
   */
  onConfirmed?: (mutation: Mutation, before: Bead | undefined, after: Bead | undefined) => void;
}

export type Listener = (event: ServerEvent) => void;

interface Pending {
  mutationId: string;
  m: Mutation;
}

function sameBead(a: Bead, b: Bead): boolean {
  if (a === b) return true;
  for (const key of Object.keys(a) as (keyof Bead)[]) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
}

function toApiError(e: unknown): ApiError {
  if (e instanceof BackendError) return e.toApiError();
  return { code: "bd_failed", message: e instanceof Error ? e.message : String(e) };
}

let fallbackIds = 0;

export class BeadStore {
  private readonly queue = new SerialQueue();
  private readonly listeners = new Set<Listener>();
  private confirmed = new Map<string, Bead>();
  private view = new Map<string, Bead>();
  private pending: Pending[] = [];
  private statuses: StatusDef[] = [];
  private version = 0;
  private loaded = false;
  private loadError: string | null = null;
  private reloadQueued = false;
  private retryDelay: number;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopWatch: (() => void) | undefined;
  private firstLoad: Promise<void> | undefined;
  private stopped = false;

  constructor(private readonly opts: StoreOptions) {
    this.retryDelay = opts.retryMs ?? 3000;
  }

  /** Config `me` changed (a settings save). Mutations from now on use it. */
  setMe(me: string): void {
    this.opts.me = me;
  }

  private get ctx(): MutationContext {
    return {
      statuses: this.statuses.map((s) => s.name),
      buckets: this.opts.buckets,
      me: this.opts.me,
      now: () => isoSeconds(new Date()),
    };
  }

  // ── lifecycle ────────────────────────────────────────────────────────────

  /** Start loading and watching. Never rejects: failures are reported as sync events and retried. */
  start(): Promise<void> {
    this.firstLoad ??= this.queue.run(() => this.reload());
    this.ensureWatch();
    return this.firstLoad;
  }

  /** Resolves once the first load attempt has finished (successfully or not). */
  async ready(): Promise<boolean> {
    await (this.firstLoad ?? this.start());
    return this.loaded;
  }

  /** Resolves once every queued write and reload has finished. */
  idle(): Promise<void> {
    return this.queue.idle();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    this.stopWatch?.();
    this.stopWatch = undefined;
  }

  private ensureWatch(): void {
    if (this.stopWatch || this.stopped) return;
    try {
      this.stopWatch = this.opts.backend.watch(() => this.requestReload());
    } catch (e) {
      this.opts.log?.(`abacus: cannot watch beads directory (will retry): ${e instanceof Error ? e.message : e}`);
      this.scheduleRetry();
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== undefined || this.stopped) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(delay * 2, this.opts.retryMaxMs ?? 60_000);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.ensureWatch();
      if (!this.loaded || this.loadError !== null) this.requestReload();
    }, delay);
  }

  // ── reads ────────────────────────────────────────────────────────────────

  get isLoaded(): boolean {
    return this.loaded;
  }

  /** The last load error, or null when the last load succeeded. */
  get error(): string | null {
    return this.loadError;
  }

  beads(): BeadsResponse {
    return { version: this.version, beads: [...this.view.values()] };
  }

  bead(id: string): Bead | undefined {
    return this.view.get(id);
  }

  /** Per bead id, the answer for that bead as of the `updated_at` it was fetched at. */
  private readonly waitingCache = new Map<string, { updatedAt: string; since: Record<string, string> }>();

  /**
   * When each waiting label (`waitingPrefix` plus a name) was last added, for open beads that carry one. Beads without such a label
   * cost nothing. One `bd history` call per labelled bead, cached until the bead's updated_at changes (any label
   * change touches it); a bead whose history cannot be read is left out so the reader falls back to updated_at.
   */
  async waitingSince(): Promise<WaitingResponse> {
    const prefix = this.opts.waitingPrefix;
    const labelled = [...this.view.values()].filter(
      (b) => b.status !== "closed" && b.labels.some((l) => isWaitingLabel(l, prefix)),
    );
    const since: Record<string, Record<string, string>> = {};
    await Promise.all(
      labelled.map(async (b) => {
        let hit = this.waitingCache.get(b.id);
        if (hit?.updatedAt !== b.updated_at) {
          try {
            const latest: Record<string, string> = {};
            for (const add of await this.opts.backend.loadLabelAdds(b.id)) {
              const prev = latest[add.label];
              if (isWaitingLabel(add.label, prefix) && (prev === undefined || Date.parse(add.at) > Date.parse(prev)))
                latest[add.label] = add.at;
            }
            hit = { updatedAt: b.updated_at, since: latest };
            this.waitingCache.set(b.id, hit);
          } catch {
            return;
          }
        }
        const mine = Object.fromEntries(Object.entries(hit.since).filter(([l]) => b.labels.includes(l)));
        if (Object.keys(mine).length > 0) since[b.id] = mine;
      }),
    );
    return { since };
  }

  /** The bead's comments, oldest first, read fresh from storage (the graph only holds the count). */
  async comments(id: string): Promise<BeadComment[]> {
    return this.opts.backend.loadComments(id);
  }

  statusList(): StatusDef[] {
    return this.statuses;
  }

  /** Receive events. A loaded store sends a snapshot at once; a failed one sends its sync error. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.loaded) listener(this.snapshotEvent());
    else if (this.loadError !== null) listener({ type: "sync", ok: false, error: this.loadError });
    return () => this.listeners.delete(listener);
  }

  private snapshotEvent(): ServerEvent {
    return { type: "snapshot", version: this.version, beads: [...this.view.values()], statuses: this.statuses };
  }

  /** Send an event to every subscriber (used by hooks to report their runs). */
  broadcast(event: ServerEvent): void {
    this.emit(event);
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (e) {
        this.opts.log?.(`abacus: event listener failed: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  // ── reload ───────────────────────────────────────────────────────────────

  /** Reload from storage soon. Requests made while one is waiting in the queue coalesce into it. */
  requestReload(): void {
    if (this.reloadQueued || this.stopped) return;
    this.reloadQueued = true;
    void this.queue.run(async () => {
      this.reloadQueued = false;
      await this.reload();
    });
  }

  private async reload(): Promise<void> {
    let beads: Bead[];
    try {
      if (!this.loaded) this.statuses = await this.opts.backend.loadStatuses();
      beads = await this.opts.backend.loadAll();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (message !== this.loadError) this.opts.log?.(`abacus: loading beads failed: ${message}`);
      this.loadError = message;
      this.emit({ type: "sync", ok: false, error: message });
      this.scheduleRetry();
      return;
    }
    const recovered = this.loadError !== null;
    this.loadError = null;
    this.retryDelay = this.opts.retryMs ?? 3000;
    this.confirmed = new Map(beads.map((b) => [b.id, b]));
    if (!this.loaded) {
      this.loaded = true;
      this.view = this.computeView();
      this.version++;
      this.emit(this.snapshotEvent());
    } else {
      this.publish({ kind: "refresh" });
    }
    if (recovered) this.emit({ type: "sync", ok: true });
  }

  // ── mutations ────────────────────────────────────────────────────────────

  private computeView(): Map<string, Bead> {
    const view = new Map(this.confirmed);
    for (const p of this.pending) applyMutation(view, p.m, this.ctx);
    return view;
  }

  /** Recompute the view and broadcast what changed. */
  private publish(cause: DiffCause): void {
    const next = this.computeView();
    const upserted: Bead[] = [];
    const removed: string[] = [];
    for (const [id, bead] of next) {
      const prev = this.view.get(id);
      if (!prev || !sameBead(prev, bead)) upserted.push(bead);
    }
    for (const id of this.view.keys()) if (!next.has(id)) removed.push(id);
    this.view = next;
    if (upserted.length === 0 && removed.length === 0) return;
    this.version++;
    this.emit({ type: "diff", version: this.version, upserted, removed, cause });
  }

  private applyResult(m: Mutation, result: WriteResult): void {
    applyMutation(this.confirmed, m, this.ctx);
    for (const id of result.deleted) this.confirmed.delete(id);
    for (const patch of result.patches) {
      const prev = this.confirmed.get(patch.id);
      if (prev) this.confirmed.set(patch.id, { ...prev, ...patch });
    }
  }

  private notifyConfirmed(m: Mutation, before: Bead | undefined, after: Bead | undefined): void {
    try {
      this.opts.onConfirmed?.(m, before, after);
    } catch (e) {
      this.opts.log?.(`abacus: onConfirmed failed: ${e instanceof Error ? e.message : e}`);
    }
  }

  /**
   * Validate, apply optimistically, and write through the backend. Resolves
   * when the write has finished (or the mutation was rejected up front).
   */
  async mutate(req: MutationRequest): Promise<MutationResponse> {
    const { mutationId: requested, ...m } = req;
    const mutationId = requested ?? globalThis.crypto?.randomUUID?.() ?? `m-${++fallbackIds}`;
    if (!this.loaded)
      return { ok: false, mutationId, error: { code: "unavailable", message: this.loadError ?? "beads are loading" } };
    const rejected = checkMutation(m as Mutation, this.view, this.ctx);
    if (rejected) return { ok: false, mutationId, error: rejected };

    const mutation = m as Mutation;
    const before: ReadonlyMap<string, Bead> = new Map(this.view);
    const entry: Pending = { mutationId, m: mutation };
    this.pending.push(entry);
    this.publish({ kind: "optimistic", mutationId });

    return this.queue.run(async (): Promise<MutationResponse> => {
      try {
        const result = await this.opts.backend.write(mutation, before);
        this.pending = this.pending.filter((p) => p !== entry);
        this.applyResult(mutation, result);
        this.publish({ kind: "confirmed", mutationId });
        this.emit({ type: "settled", mutationId, ok: true });
        this.notifyConfirmed(mutation, before.get(mutation.id), this.confirmed.get(mutation.id));
        // Deletes rewrite references in other beads' text; pick those up.
        if (mutation.op === "delete") this.requestReload();
        return { ok: true, mutationId };
      } catch (e) {
        const error = toApiError(e);
        this.pending = this.pending.filter((p) => p !== entry);
        if (error.current) this.confirmed.set(error.current.id, error.current);
        this.publish({ kind: "rollback", mutationId });
        this.emit({ type: "settled", mutationId, ok: false, error });
        // A failed multi-step write is undone in bd, but re-read to be sure the view matches storage.
        this.requestReload();
        return { ok: false, mutationId, error };
      }
    });
  }
}
