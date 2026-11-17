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

const TREE_KEY = "abacus.treeFolds";

/** The epic tree's fold overrides, by row key (lib/epic-tree.ts), kept apart from the board's. */
export const treeFoldState = $state<{ overrides: FoldOverrides }>({ overrides: parseFolds(readPref(TREE_KEY)) });

/** Fold (true) or open (false) tree rows, and remember the choice. */
export function setTreeFolds(keys: readonly string[], folded: boolean): void {
  if (keys.length === 0) return;
  treeFoldState.overrides = withFolds(treeFoldState.overrides, keys, folded);
  writePref(TREE_KEY, treeFoldState.overrides);
}
