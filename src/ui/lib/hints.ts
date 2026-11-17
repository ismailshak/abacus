/**
 * The key hints in the top bar, per view scope. Pure. Keys are read from the
 * keymap (each command's first binding), so a hint stays right when a binding
 * changes.
 */
import { BINDINGS, keyCaps, sequencesFor, type Binding } from "./keys.ts";

export interface Hint {
  /** One entry per key cap, e.g. ["j", "k", "h", "l"]. */
  keys: string[];
  label: string;
}

type HintScope = "board" | "tree" | "attention";

const HINTS: Record<HintScope, readonly { commands: readonly string[]; label: string }[]> = {
  board: [
    { commands: ["focus.down", "focus.up", "focus.left", "focus.right"], label: "move" },
    { commands: ["card.moveLeft", "card.moveRight"], label: "change lane" },
    { commands: ["card.open"], label: "open" },
  ],
  tree: [
    { commands: ["tree.down", "tree.up"], label: "move" },
    { commands: ["tree.open"], label: "open" },
    { commands: ["tree.foldToggle"], label: "fold" },
    { commands: ["tree.graph"], label: "graph" },
    { commands: ["attention.toggle"], label: "needs attention" },
  ],
  attention: [
    { commands: ["attention.down", "attention.up", "attention.left", "attention.right"], label: "move" },
    { commands: ["attention.open"], label: "open" },
    { commands: ["attention.graph"], label: "graph" },
    { commands: ["attention.switch"], label: "tree" },
    { commands: ["attention.close"], label: "close" },
  ],
};

/** The hints for a view scope (see viewScope in view.ts). Commands with no binding are left out. */
export function hintsFor(scope: HintScope, bindings: readonly Binding[] = BINDINGS): Hint[] {
  return HINTS[scope].flatMap(({ commands, label }) => {
    const keys = commands.flatMap((c) => {
      const seq = sequencesFor(c, bindings)[0];
      return seq === undefined ? [] : keyCaps(seq);
    });
    return keys.length === 0 ? [] : [{ keys, label }];
  });
}
