/**
 * The client's copy of the server graph plus its own unconfirmed mutations.
 * Pure (no network, no Svelte) so it can be unit tested; store.svelte.ts
 * drives it from the WebSocket and fetch.
 *
 * view = server beads + pending mutations re-applied on top. A pending
 * mutation is dropped as soon as any diff names it (the server's view then
 * carries it, or it was rolled back), when it settles, or when the request
 * failed before the server applied it.
 */
import { applyMutation, checkMutation, isoSeconds, type MutationContext } from "../../shared/mutations.ts";
import type { Bead, Config, Mutation, ServerEvent, StatusDef } from "../../shared/types.ts";

export const NO_BEADS: ReadonlyMap<string, Bead> = new Map();

/** The context the shared mutation logic needs, from the status list and config. */
export function mutationContext(statuses: readonly string[], config: Pick<Config, "buckets" | "me">): MutationContext {
  return { statuses, bucketPrefix: config.buckets.prefix, me: config.me, now: () => isoSeconds(new Date()) };
}

export type DiffResult = "ok" | "stale" | "gap";

export class BeadMirror {
  version = -1;
  statuses: StatusDef[] = [];
  #server = new Map<string, Bead>();
  #pending = new Map<string, Mutation>();

  get loaded(): boolean {
    return this.version >= 0;
  }

  get pendingCount(): number {
    return this.#pending.size;
  }

  snapshot(version: number, beads: readonly Bead[], statuses?: StatusDef[]): void {
    this.version = version;
    this.#server = new Map(beads.map((b) => [b.id, b]));
    if (statuses) this.statuses = statuses;
  }

  /** Apply a diff. "gap" means a diff was missed: reconnect for a fresh snapshot. */
  diff(ev: Extract<ServerEvent, { type: "diff" }>): DiffResult {
    if (ev.version <= this.version) return "stale";
    if (ev.version !== this.version + 1) return "gap";
    this.version = ev.version;
    const next = new Map(this.#server);
    for (const b of ev.upserted) next.set(b.id, b);
    for (const id of ev.removed) next.delete(id);
    this.#server = next;
    if (ev.cause.kind !== "refresh") this.#pending.delete(ev.cause.mutationId);
    return "ok";
  }

  add(mutationId: string, m: Mutation): void {
    this.#pending.set(mutationId, m);
  }

  /** Forget a pending mutation. Returns whether it was still pending. */
  drop(mutationId: string): boolean {
    return this.#pending.delete(mutationId);
  }

  has(mutationId: string): boolean {
    return this.#pending.has(mutationId);
  }

  /** The beads to show. The same Map object as the server's when nothing is pending. */
  view(ctx: MutationContext): ReadonlyMap<string, Bead> {
    if (this.#pending.size === 0) return this.#server;
    const out = new Map(this.#server);
    for (const m of this.#pending.values()) {
      if (checkMutation(m, out, ctx) === null) applyMutation(out, m, ctx);
    }
    return out;
  }
}
