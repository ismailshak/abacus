/**
 * The client store: beads from the server, kept live over /api/events, with
 * optimistic mutations. Components read `store.beads` (a Map that is replaced,
 * never mutated, on every change) and call `store.mutate`.
 */
import { indexGraph } from "../../shared/graph.ts";
import { checkMutation, type MutationContext } from "../../shared/mutations.ts";
import type {
  ApiError,
  ApiErrorCode,
  Bead,
  BeadsResponse,
  Config,
  Lane,
  Mutation,
  MutationResponse,
  ServerEvent,
} from "../../shared/types.ts";
import { laneIndexFor } from "./board.ts";
import { BeadMirror, mutationContext, NO_BEADS } from "./sync.ts";

export type Connection = "connecting" | "live" | "offline";

/** Codes the server returns before applying anything, so no events will follow. */
const REJECTED_UPFRONT: readonly ApiErrorCode[] = ["invalid", "not_found", "unavailable"];
/** How long to keep showing a pending change after its response, waiting for the WebSocket to catch up. */
const PENDING_GRACE_MS = 4000;

export interface StoreOptions {
  config: Config;
  /** Called once per failed mutation (after it has been undone locally). */
  onError?: (m: Mutation, error: ApiError) => void;
  /** Called when a status change that moved a bead to another lane has been confirmed by the server (never on rollback). */
  onLaneChange?: (bead: Bead, lane: Lane) => void;
}

export class BoardStore {
  beads = $state.raw<ReadonlyMap<string, Bead>>(NO_BEADS);
  statuses = $state.raw<string[]>([]);
  loaded = $state(false);
  connection = $state<Connection>("connecting");
  /** Set while the server cannot read the beads database. */
  syncError = $state<string | null>(null);
  /** Mutations sent and not yet answered. */
  saving = $state(0);
  index = $derived(indexGraph(this.beads.values()));

  #mirror = new BeadMirror();
  #ws: WebSocket | null = null;
  #retry = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;
  #opts: StoreOptions;

  constructor(opts: StoreOptions) {
    this.#opts = opts;
  }

  get ctx(): MutationContext {
    return mutationContext(this.statuses, this.#opts.config);
  }

  start(): void {
    this.#stopped = false;
    this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#ws?.close();
    this.#ws = null;
  }

  #publish(): void {
    this.beads = this.#mirror.view(this.ctx);
  }

  #connect(): void {
    clearTimeout(this.#timer);
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/events`;
    const ws = new WebSocket(url);
    this.#ws = ws;
    this.connection = "connecting";
    ws.onopen = () => {
      this.#retry = 0;
      this.connection = "live";
    };
    ws.onmessage = (msg) => {
      if (this.#ws !== ws || typeof msg.data !== "string") return;
      this.#handle(JSON.parse(msg.data) as ServerEvent, ws);
    };
    ws.onclose = () => {
      if (this.#ws !== ws) return;
      this.#ws = null;
      this.connection = "offline";
      if (this.#stopped) return;
      const delay = Math.min(5000, 500 * 2 ** this.#retry++);
      this.#timer = setTimeout(() => this.#connect(), delay);
    };
  }

  #handle(ev: ServerEvent, ws: WebSocket): void {
    switch (ev.type) {
      case "snapshot":
        this.#mirror.snapshot(ev.version, ev.beads, ev.statuses);
        this.statuses = ev.statuses.map((s) => s.name);
        this.loaded = true;
        this.syncError = null;
        this.#publish();
        return;
      case "diff":
        if (this.#mirror.diff(ev) === "gap") {
          // Missed a diff: a fresh connection starts with a snapshot.
          ws.close();
          this.#ws = null;
          this.#connect();
          return;
        }
        this.#publish();
        return;
      case "settled":
        if (this.#mirror.drop(ev.mutationId)) this.#publish();
        return;
      case "sync":
        this.syncError = ev.ok ? null : (ev.error ?? "cannot read the beads database");
        return;
    }
  }

  /**
   * Show a change locally without sending it (the undo window before a
   * delete). Returns a function that takes it back; call it after `mutate`
   * has sent the real change, or to cancel.
   */
  hold(m: Mutation): () => void {
    const id = `hold-${crypto.randomUUID()}`;
    this.#mirror.add(id, m);
    this.#publish();
    return () => {
      if (this.#mirror.drop(id)) this.#publish();
    };
  }

  /** Re-read everything over HTTP (used when the WebSocket is down). */
  async refetch(): Promise<void> {
    try {
      const res = await fetch("/api/beads");
      if (!res.ok) return;
      const body = (await res.json()) as BeadsResponse;
      if (body.version >= this.#mirror.version) {
        this.#mirror.snapshot(body.version, body.beads);
        this.loaded = true;
        this.#publish();
      }
    } catch {
      // Offline; the WebSocket reconnect will bring a snapshot.
    }
  }

  /**
   * Apply a change at once and send it. Resolves with the server's answer.
   * Failures are undone locally and reported through `onError`, unless the
   * caller passes `quiet` and presents the failure itself.
   */
  async mutate(m: Mutation, opts: { quiet?: boolean } = {}): Promise<MutationResponse> {
    const mutationId = crypto.randomUUID();
    const local = checkMutation(m, this.beads, this.ctx);
    if (local) {
      if (!opts.quiet) this.#opts.onError?.(m, local);
      return { ok: false, mutationId, error: local };
    }
    const before = m.op === "status" ? this.beads.get(m.id) : undefined;
    this.#mirror.add(mutationId, m);
    this.#publish();
    this.saving++;
    let res: MutationResponse;
    try {
      const r = await fetch("/api/mutations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...m, mutationId }),
      });
      res = (await r.json()) as MutationResponse;
    } catch {
      res = { ok: false, mutationId, error: { code: "unavailable", message: "Could not reach the abacus server" } };
    } finally {
      this.saving--;
    }
    const live = this.connection === "live";
    if (!res.ok && (REJECTED_UPFRONT.includes(res.error.code) || !live)) {
      this.#mirror.drop(mutationId);
      this.#publish();
    } else if (!live) {
      this.#mirror.drop(mutationId);
      void this.refetch();
    } else {
      // The WebSocket normally drops it first; this only covers a lost event.
      setTimeout(() => {
        if (this.#mirror.drop(mutationId)) this.#publish();
      }, PENDING_GRACE_MS);
    }
    if (!res.ok && !opts.quiet) this.#opts.onError?.(m, res.error);
    if (res.ok && m.op === "status" && before) {
      const lanes = this.#opts.config.board.lanes;
      const to = laneIndexFor(m.status, lanes);
      const lane = lanes[to];
      if (lane && to !== laneIndexFor(before.status, lanes))
        this.#opts.onLaneChange?.(this.beads.get(m.id) ?? before, lane);
    }
    return res;
  }
}
