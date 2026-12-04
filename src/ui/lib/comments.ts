import type { BeadComment, CommentsResponse } from "../../shared/types.ts";
import { errorMessage } from "./api-error.ts";

/** A bead's comments, oldest first (GET /api/beads/:id/comments). Rejects with a readable message on failure. */
export async function fetchComments(id: string, signal?: AbortSignal): Promise<BeadComment[]> {
  const res = await fetch(`/api/beads/${encodeURIComponent(id)}/comments`, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(await errorMessage(res));
  return ((await res.json()) as CommentsResponse).comments;
}
