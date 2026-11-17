/**
 * The user's fold overrides, shared by the board, kept per browser in localStorage
 * (lib/prefs.ts) so they survive a reload. Pure rules live in folds.ts.
 */
import { parseFolds, withFolds, type FoldOverrides } from "./folds.ts";
import { readPref, writePref } from "./prefs.ts";

const STORE_KEY = "abacus.folds";

export const foldState = $state<{ overrides: FoldOverrides }>({ overrides: parseFolds(readPref(STORE_KEY)) });

/** Fold (true) or open (false) the groups, and remember the choice. */
export function setFolds(groups: readonly string[], folded: boolean): void {
  if (groups.length === 0) return;
  foldState.overrides = withFolds(foldState.overrides, groups, folded);
  writePref(STORE_KEY, foldState.overrides);
}
