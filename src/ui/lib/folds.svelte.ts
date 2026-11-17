/**
 * The user's fold overrides, shared by the board, kept per browser in localStorage
 * (lib/prefs.ts) so they survive a reload. Pure rules live in folds.ts. The epic
 * tree's folds and its "Closed" toggle are kept here the same way.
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

const SHOW_CLOSED_KEY = "abacus.treeShowClosed";

/** Whether the epic tree shows closed epics; its "Closed" toggle, remembered like the folds. */
export const treeClosed = $state<{ shown: boolean }>({ shown: readPref(SHOW_CLOSED_KEY) === true });

/** Show (true) or hide (false) closed epics in the tree, and remember the choice. */
export function setTreeShowClosed(shown: boolean): void {
  treeClosed.shown = shown;
  writePref(SHOW_CLOSED_KEY, shown);
}
