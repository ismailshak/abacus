/**
 * The one link popover (LinkMenu.svelte, mounted by Shell): a card's link marker with several
 * links opens it under the marker. It lives outside the lanes so their scrolling never clips it.
 */
import type { ResolvedLink } from "./links.ts";

export interface LinkMenuState {
  /** Shown as the popover's heading, e.g. "2 PRs". */
  title: string;
  links: ResolvedLink[];
  /** Viewport position of the anchor's bottom-right corner; the popover hangs from it. */
  right: number;
  top: number;
  /** Where focus goes back to when the popover closes. */
  returnTo: HTMLElement | null;
}

export const linkMenu = $state<{ open: LinkMenuState | null }>({ open: null });

/** Open the popover under `anchor`, or close it when it is already open for the same anchor. */
export function toggleLinkMenu(anchor: HTMLElement, title: string, links: ResolvedLink[]): void {
  if (linkMenu.open && linkMenu.open.returnTo === anchor) {
    linkMenu.open = null;
    return;
  }
  const r = anchor.getBoundingClientRect();
  linkMenu.open = { title, links, right: r.right, top: r.bottom + 4, returnTo: anchor };
}
