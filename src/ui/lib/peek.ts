/**
 * Dependency peek (hold r): which beads relate to an anchor card and how, where each one
 * shows on the board, and the text for the labels and the relations bar. Pure; unit tested
 * in test/ui-peek.test.ts.
 *
 * Roles, strongest first (a bead with several relations gets the first):
 * - blocker: the anchor depends on it through "blocks".
 * - blocked: it depends on the anchor through "blocks".
 * - related: a soft link (related, discovered-from, supersedes) in either direction.
 * Closed beads count. Parent/child is not a relation here: nesting already shows it.
 */
import type { GraphIndex } from "../../shared/graph.ts";
import { groupHead, findStop, type BoardView } from "./board.ts";
import { headerParent } from "./nesting.ts";

export type PeekRole = "blocker" | "blocked" | "related";

/** Strongest first. */
export const PEEK_ROLES: readonly PeekRole[] = ["blocker", "blocked", "related"];

const SOFT_LINKS: ReadonlySet<string> = new Set(["related", "discovered-from", "supersedes"]);

const roleRank = (r: PeekRole): number => PEEK_ROLES.indexOf(r);

/** Corner label on a card, for an open relative and a closed one. */
const CARD_LABELS: Record<PeekRole, readonly [open: string, closed: string]> = {
  blocker: ["Blocks this", "Was blocking"],
  blocked: ["Waiting on this", "Was waiting"],
  related: ["Related", "Related"],
};

/** Group heading in the relations bar. */
export const PEEK_GROUPS: Record<PeekRole, string> = {
  blocker: "Blocked by",
  blocked: "Blocks",
  related: "Related",
};

export function roleLabel(role: PeekRole, closed: boolean): string {
  return CARD_LABELS[role][closed ? 1 : 0];
}

/** Every bead related to `anchorId`, with its role. Empty when the anchor is unknown or has no links. */
export function peekRelations(anchorId: string, index: Pick<GraphIndex, "byId" | "dependents">): Map<string, PeekRole> {
  const out = new Map<string, PeekRole>();
  const anchor = index.byId.get(anchorId);
  if (!anchor) return out;
  const put = (id: string, role: PeekRole): void => {
    if (id === anchorId) return;
    const prev = out.get(id);
    if (prev === undefined || roleRank(role) < roleRank(prev)) out.set(id, role);
  };
  for (const d of anchor.dependencies) {
    if (d.type === "blocks") put(d.depends_on_id, "blocker");
    else if (SOFT_LINKS.has(d.type)) put(d.depends_on_id, "related");
  }
  for (const id of new Set(index.dependents.get(anchorId) ?? [])) {
    for (const d of index.byId.get(id)?.dependencies ?? []) {
      if (d.depends_on_id !== anchorId) continue;
      if (d.type === "blocks") put(id, "blocked");
      else if (SOFT_LINKS.has(d.type)) put(id, "related");
    }
  }
  return out;
}

/**
 * The card a peek starts from: the hovered card if it is shown, else the focused one (a group
 * header stands for its parent, when the parent is shown as a card). Null when neither is.
 */
export function peekAnchor(view: BoardView, hoverId: string | null, focusId: string | null): string | null {
  const shown = (id: string | null): id is string =>
    id !== null && headerParent(id) === null && findStop(view, id) !== null;
  if (shown(hoverId)) return hoverId;
  const focus = focusId === null ? null : (headerParent(focusId) ?? focusId);
  return shown(focus) ? focus : null;
}

export interface PeekTarget {
  /** The related bead. */
  id: string;
  role: PeekRole;
  label: string;
  /**
   * The board element that stands for it (a `data-id`): its own card, the head of the folded group
   * hiding it, or null when it is not on the board (closed outside the Done window, deferred and
   * hidden, filtered out).
   */
  stop: string | null;
}

/** Where each relative shows, in role order then id order. */
export function peekTargets(view: BoardView, rels: ReadonlyMap<string, PeekRole>): PeekTarget[] {
  const shown = new Set<string>();
  for (const lv of view.lanes) for (const r of lv.visible) if (r.kind === "card") shown.add(r.bead.id);
  const out: PeekTarget[] = [];
  for (const [id, role] of rels) {
    const closed = view.byId.get(id)?.status === "closed";
    out.push({ id, role, label: roleLabel(role, closed), stop: shown.has(id) ? id : groupHead(view, id) });
  }
  return out.sort((a, b) => roleRank(a.role) - roleRank(b.role) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export interface PeekMark {
  role: PeekRole;
  label: string;
}

/** How a card or header looks while peeking: the anchor, dimmed, or ringed with a role. */
export type PeekState = "anchor" | "dim" | PeekMark;

/** What the board hands each lane while peeking. */
export interface PeekView {
  anchor: string;
  /** Rings and labels by element id. */
  marks: ReadonlyMap<string, PeekMark>;
  /** Everything else dims; false when the anchor has no links, so nothing is hidden for nothing. */
  spotlight: boolean;
}

/**
 * Ring and label per element id. A relative's own card wins; a relative hidden in a folded group
 * marks the group's head with its own label (the strongest role if several hide there). The anchor
 * is never marked, even when it heads a group that hides a relative.
 */
export function peekMarks(targets: readonly PeekTarget[], anchor: string): Map<string, PeekMark> {
  const marks = new Map<string, PeekMark>();
  for (const t of targets) if (t.stop === t.id) marks.set(t.id, { role: t.role, label: t.label });
  const direct = new Set(marks.keys());
  for (const t of targets) {
    if (t.stop === null || t.stop === t.id || t.stop === anchor || direct.has(t.stop)) continue;
    const prev = marks.get(t.stop);
    if (!prev || roleRank(t.role) < roleRank(prev.role)) marks.set(t.stop, { role: t.role, label: t.label });
  }
  return marks;
}

/** The state for one element, or undefined when nothing is peeking. */
export function peekState(peek: PeekView | null, id: string): PeekState | undefined {
  if (!peek || (!peek.spotlight && id !== peek.anchor)) return undefined;
  if (id === peek.anchor) return "anchor";
  return peek.marks.get(id) ?? "dim";
}

/** The data attributes a card or header carries for a state: `data-peek` (anchor, dim or the role) and `data-rel` (the label). */
export function peekAttrs(state: PeekState | undefined): { "data-peek"?: string; "data-rel"?: string } {
  if (state === undefined) return {};
  return typeof state === "string" ? { "data-peek": state } : { "data-peek": state.role, "data-rel": state.label };
}

export interface PeekGroup {
  role: PeekRole;
  heading: string;
  targets: PeekTarget[];
}

/** The relations bar's groups: only roles that have relatives. */
export function peekGroups(targets: readonly PeekTarget[]): PeekGroup[] {
  return PEEK_ROLES.map((role) => ({
    role,
    heading: PEEK_GROUPS[role],
    targets: targets.filter((t) => t.role === role),
  })).filter((g) => g.targets.length > 0);
}
