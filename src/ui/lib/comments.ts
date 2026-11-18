import type { BeadComment, CommentsResponse } from "../../shared/types.ts";

/** A bead's comments, oldest first (GET /api/beads/:id/comments). Rejects with a readable message on failure. */
export async function fetchComments(id: string, signal?: AbortSignal): Promise<BeadComment[]> {
  const res = await fetch(`/api/beads/${encodeURIComponent(id)}/comments`, signal ? { signal } : undefined);
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: unknown } };
      if (typeof body.error?.message === "string") message = body.error.message;
    } catch {
      // keep the status text
    }
    throw new Error(message);
  }
  return ((await res.json()) as CommentsResponse).comments;
}
