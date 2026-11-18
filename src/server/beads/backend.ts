import type { ApiError, Bead, BeadComment, LabelAdd, Mutation, StatusDef } from "../../shared/types.ts";

/** A failure the store reports to clients as an ApiError. */
export class BackendError extends Error {
  override name = "BackendError";
  constructor(
    readonly code: ApiError["code"],
    message: string,
    readonly current?: Bead,
  ) {
    super(message);
  }

  toApiError(): ApiError {
    return this.current
      ? { code: this.code, message: this.message, current: this.current }
      : { code: this.code, message: this.message };
  }
}

/** What a successful write changed, as the backend reports it. */
export interface WriteResult {
  /** Fresh values for written beads. Only the listed keys are applied; others keep their previous value. */
  patches: (Partial<Bead> & { id: string })[];
  /** Beads that no longer exist. */
  deleted: string[];
}

/**
 * Storage behind the bead store. The bd CLI adapter implements it today; an
 * HTTP adapter (e.g. a future bd server) can implement it later without
 * touching the store or the API.
 */
export interface BeadsBackend {
  /** Every bead, including closed ones. */
  loadAll(): Promise<Bead[]>;
  /** Valid statuses, built-in and custom. */
  loadStatuses(): Promise<StatusDef[]>;
  /** One bead read fresh from storage, or null if it does not exist. */
  loadOne(id: string): Promise<Bead | null>;
  /** Every time a label was added to the bead, from storage's audit events (newest or oldest first, unspecified). */
  loadLabelAdds(id: string): Promise<LabelAdd[]>;
  /** The bead's comments, oldest first. */
  loadComments(id: string): Promise<BeadComment[]>;
  /**
   * Perform a checked mutation. `view` is the graph the mutation was checked
   * against (used e.g. to expand deletes to children). Rejects with a
   * BackendError when storage refuses.
   */
  write(m: Mutation, view: ReadonlyMap<string, Bead>): Promise<WriteResult>;
  /**
   * Call onChange (debounced) whenever storage may have changed, including
   * after our own writes. Returns a function that stops watching.
   */
  watch(onChange: () => void): () => void;
}
