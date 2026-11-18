import { copyText } from "./clipboard.ts";
import { showToast } from "./toasts.svelte.ts";

/** Copy text for a command and say so in a toast ("Copied <what>"), or say it failed. */
export async function copyWithToast(text: string, what: string): Promise<void> {
  if (await copyText(text)) showToast(`Copied ${what}`);
  else showToast(`Could not copy ${what}`, { tone: "error" });
}

/** The current page's origin and path, without query or hash: the base of a deep link to a bead. */
export const pageBase = (): string => `${location.origin}${location.pathname}`;
