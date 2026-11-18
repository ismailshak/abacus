/**
 * Pure helpers behind the "act on the focused bead" commands (copy ID, copy link, move to lane N).
 * The handlers are in Board.svelte (and BeadModal.svelte for the copy commands); these are the
 * decisions they make, kept here so they can be tested without a DOM.
 */
import type { Bead, LinkRule } from "../../shared/types.ts";
import { linkFor } from "./links.ts";

/** Query parameter of a board URL that opens a bead's modal on load. */
export const BEAD_PARAM = "bead";

/** The bead a query string asks to open (`?bead=<id>`), or null. */
export function beadFromSearch(search: URLSearchParams | string): string | null {
  const id = new URLSearchParams(search).get(BEAD_PARAM)?.trim();
  return id ? id : null;
}

/** The query string without the bead parameter (other keys kept), as "" or "?...". */
export function withoutBeadParam(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(BEAD_PARAM);
  const s = params.toString();
  return s ? `?${s}` : "";
}

/** A board URL that opens a bead: `base` is the page's origin and path, without query or hash. */
export function beadUrl(base: string, id: string): string {
  return `${base}?${new URLSearchParams({ [BEAD_PARAM]: id }).toString()}`;
}

export interface CopyLink {
  url: string;
  /** "external": the bead's own link (tracker); "board": a board URL that opens it. */
  kind: "external" | "board";
}

/** What "copy link" copies: the bead's external link when a rule gives one, else the board URL. */
export function linkToCopy(
  bead: Pick<Bead, "id" | "external_ref">,
  rules: readonly LinkRule[],
  base: string,
): CopyLink {
  const link = linkFor(bead, rules);
  return link ? { url: link.url, kind: "external" } : { url: beadUrl(base, bead.id), kind: "board" };
}

/** The lane index (0-based) a "m <n>" sequence names, or null when it is not a number key or there is no such lane. */
export function laneFromSeq(seq: string, laneCount: number): number | null {
  const n = Number(seq.split(" ").at(-1));
  return Number.isInteger(n) && n >= 1 && n <= laneCount ? n - 1 : null;
}
