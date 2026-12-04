/** The message of a failed API response: the server's `error.message`, or `HTTP <status>` when the body has none. */
export async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: unknown } };
    if (typeof body.error?.message === "string") return body.error.message;
  } catch {
    // not JSON
  }
  return `HTTP ${res.status}`;
}
