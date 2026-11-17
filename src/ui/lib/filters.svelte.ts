/**
 * Reactive search and filter state, shared by the top bar's search input, the
 * filter row, the cards and the board. Mirrored into the URL query string
 * (Shell calls readUrl once and writeUrl in an effect). The matching logic and
 * the URL format are in filter.ts.
 */
import { emptyFilter, filterFromParams, filterToParams, type FilterState, type UrlContext } from "./filter.ts";

export const filters = $state<FilterState>(emptyFilter());

export type FilterMenuName = "epic" | "bucket" | "label" | "type" | "priority" | "assignee";

export const filterUi = $state<{
  /** The open filter popover, or null. */
  open: FilterMenuName | null;
}>({ open: null });

export function clearFilters(): void {
  Object.assign(filters, emptyFilter());
}

/** Add or remove one value of a multi-select filter. */
export function toggleValue<T>(list: T[], value: T): void {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1);
  else list.push(value);
}

/** Add a value to a multi-select filter; already there is a no-op. */
export function addValue<T>(list: T[], value: T): void {
  if (!list.includes(value)) list.push(value);
}

/** Replace the filter state with the one in the current URL. */
export function readUrl(ctx: UrlContext): void {
  Object.assign(filters, filterFromParams(location.search, ctx));
}

/** Write the filter state into the URL (replaceState, no history entry). Reads every filter field, so an effect calling it re-runs on any change. */
export function writeUrl(ctx: UrlContext): void {
  const params = filterToParams(filters, location.search, ctx).toString();
  const next = `${location.pathname}${params ? `?${params}` : ""}${location.hash}`;
  if (next !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, "", next);
}

/**
 * Set by the board while it is mounted: move keyboard focus onto the board,
 * to the first card ("first") or the card that had focus ("current"). Used by
 * the search input on Enter and Esc. A plain object, not reactive.
 */
export const boardFocus: { to: (where: "first" | "current") => void } = { to: () => {} };
