<!--
  Stands in for a subtask group's parent in a lane the parent is not in (it sits in another lane,
  is closed outside the Done window, deferred and hidden, or filtered out). Clicking it opens the
  parent; the board handles the click by `data-open`. Not draggable and, for now, not a focus stop.
-->
<script lang="ts">
  import { shortTitle } from "../lib/bead-info.ts";
  import { getApp } from "../lib/context.ts";

  interface Props {
    parentId: string;
    /** The FLIP id, so the header animates with the cards. */
    flipKey: string;
  }

  const { parentId, flipKey }: Props = $props();
  const { store } = getApp();

  const parent = $derived(store.index.byId.get(parentId));
  const title = $derived(parent ? shortTitle(parent.title) : parentId);
  const kids = $derived(store.index.children.get(parentId) ?? []);
  const done = $derived(kids.filter((id) => store.index.byId.get(id)?.status === "closed").length);
</script>

<div
  class="group-header"
  data-open={parentId}
  data-flip={flipKey}
  role="button"
  tabindex="-1"
  aria-label="Subtasks of {title}, {done} of {kids.length} closed"
  title="Subtasks of {parentId}: {parent?.title ?? ''}"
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
    cursor: pointer;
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
  .group-header svg {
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
