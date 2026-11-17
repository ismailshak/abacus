<!--
  One line in a needs-attention column: type icon, optional person chip, title, the epic dimmed, and
  the column's measure at the right. The tooltip carries the id, the full title and the epic. Keyboard
  focus is roving: AttentionDrawer gives the focused row tabindex 0, moves DOM focus between rows and
  handles clicks.
-->
<script lang="ts">
  import { attentionTooltip, type AttentionRow } from "../lib/attention.ts";
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import TypeIcon from "./TypeIcon.svelte";

  interface Props {
    row: AttentionRow;
    /** The drawer's focus stop: tabindex 0, the rest -1. */
    active: boolean;
  }

  const { row, active }: Props = $props();
</script>

<div
  class="row"
  role="button"
  tabindex={active ? 0 : -1}
  data-id={row.id}
  data-key={row.key}
  aria-label="{row.title}{row.epic ? `, in ${row.epic.title}` : ''}, {row.measure.text}"
  use:tooltip={{ text: attentionTooltip(row), placement: "top" }}
>
  <TypeIcon type={row.type} />
  {#if row.person}
    <span class="person">{row.person}</span>
  {/if}
  <span class="title">{row.title}</span>
  {#if row.epic}
    <span class="epic">{row.epic.title}</span>
  {/if}
  <span class="measure" data-tone={row.measure.tone}>{row.measure.text}</span>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 30px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text);
    font-size: 13px;
    cursor: pointer;
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .row:hover {
    background: var(--surface-sunken);
  }
  .row:focus {
    outline: none;
  }
  .row:focus-visible {
    background: var(--surface-selected);
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }
  .row :global(.type-icon) {
    flex: none;
  }
  .person {
    flex: none;
    max-width: 9em;
    padding: 0 6px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--surface-sunken);
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The epic gives way before the title does. */
  .epic {
    flex: 0 3 auto;
    min-width: 0;
    max-width: 45%;
    overflow: hidden;
    color: var(--text-subtle);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .measure {
    flex: none;
    margin-left: auto;
    padding-left: 4px;
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .measure[data-tone="soon"] {
    color: var(--warning-text);
  }
  .measure[data-tone="overdue"] {
    color: var(--danger-text);
  }
</style>
