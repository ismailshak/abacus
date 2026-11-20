<!--
  Stands in for a subtask group's parent in a lane the parent is not in (it sits in another lane,
  is closed outside the Done window, deferred and hidden, or filtered out). Clicking it opens the
  parent (the board handles the click by `data-open`), and it is a keyboard focus stop: its `data-id`
  is the header key, and Enter opens the parent. While the modal is open it rings from the logical focus,
  as a card does (lib/focus-ring.ts). Not draggable. The chevron folds the group
  (the board handles the click by `data-fold`).
-->
<script lang="ts">
  import { showsLogicalRing } from "../lib/focus-ring.ts";
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { shortTitle } from "../lib/bead-info.ts";
  import { getApp } from "../lib/context.ts";
  import type { GroupInfo } from "../lib/folds.ts";
  import { ui } from "../lib/ui.svelte.ts";

  interface Props {
    parentId: string;
    /** The FLIP id, so the header animates with the cards. */
    flipKey: string;
    /** 0 for the board's one tabbable stop (roving tabindex), else -1. */
    tabindex?: number;
    fold: GroupInfo & { group: string };
  }

  const { parentId, flipKey, tabindex = -1, fold }: Props = $props();
  const { store } = getApp();

  const parent = $derived(store.index.byId.get(parentId));
  const title = $derived(parent ? shortTitle(parent.title) : parentId);
  const kids = $derived(store.index.children.get(parentId) ?? []);
  const done = $derived(kids.filter((id) => store.index.byId.get(id)?.status === "closed").length);
  /** The modal is open: DOM focus is in it, so the ring follows the logical focus instead. */
  const ringed = $derived(showsLogicalRing(flipKey, ui));
</script>

<div
  class="group-header"
  class:is-focused={ringed}
  data-id={flipKey}
  data-open={parentId}
  data-flip={flipKey}
  data-ctx="card"
  role="button"
  {tabindex}
  aria-label="Subtasks of {title}, {done} of {kids.length} closed"
  use:tooltip={`Subtasks of ${parentId}: ${parent?.title ?? ""}`}
>
  <button
    type="button"
    class="fold"
    tabindex="-1"
    data-fold={fold.group}
    aria-expanded={!fold.folded}
    aria-label="{fold.folded ? 'Show' : 'Hide'} {fold.count} subtask{fold.count === 1 ? '' : 's'}"
    use:tooltip={{
      text: fold.folded ? `Show ${fold.count} subtask${fold.count === 1 ? "" : "s"}` : "Hide subtasks",
      command: "fold.toggle",
    }}
    onpointerdown={(e) => e.stopPropagation()}
    ><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
      ><path d="M4 6l4 4 4-4" /></svg
    >{#if fold.folded}<span>{fold.count}</span>{/if}</button
  >
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
    <path d="M3 3v5.5a2 2 0 0 0 2 2h7.5M10 7.5l2.5 3-2.5 3" />
  </svg>
  <span class="group-title">{title}</span>
  <span class="group-count">{done}/{kids.length}</span>
</div>

<style>
  .group-header {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 6px 10px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-card);
    color: var(--text-subtle);
    font-size: 12px;
    cursor: var(--pointer);
    user-select: none;
    -webkit-user-select: none;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .group-header:hover {
    border-color: var(--card-hover-border);
    color: var(--text-muted);
  }
  .group-header:focus {
    outline: none;
  }
  .group-header:focus-visible,
  .group-header.is-focused {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }
  .fold {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex: none;
    height: 19px;
    padding: 0 3px;
    margin: 0 -3px;
    border: 0;
    border-radius: var(--radius-tag);
    background: none;
    color: var(--text-subtle);
    font: inherit;
    font-family: var(--font-mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    cursor: var(--pointer);
  }
  .fold:hover {
    color: var(--text);
    background: var(--surface-sunken);
  }
  .fold svg {
    width: 12px;
    height: 12px;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .fold[aria-expanded="false"] svg {
    transform: rotate(-90deg);
  }
  .group-header > svg {
    width: 11px;
    height: 11px;
    flex: none;
  }
  .group-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .group-count {
    flex: none;
    font-family: var(--font-mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
</style>
