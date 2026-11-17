<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import type { LaneView } from "../lib/board.ts";
  import { peekState, type PeekRole, type PeekView } from "../lib/peek.ts";
  import Card from "./Card.svelte";
  import GroupHeader from "./GroupHeader.svelte";

  interface Props {
    lv: LaneView;
    now: number;
    /** The board's one tabbable stop (a card's id or a group header's key). */
    activeId: string | null;
    /** The card being dragged, if any. */
    dragId: string | null;
    /** A drag is over this lane and would drop here. */
    over: boolean;
    /** Where the drop slot goes (an index into the lane's visible rows), with the dragged card's height. */
    slot: { index: number; height: number } | null;
    /** Text after the count, e.g. "last 7 days". */
    note?: string;
    /** The deferred toggle, shown on the lane that holds deferred beads. */
    deferred?: { count: number; shown: boolean; toggle: () => void } | null;
    /** A search or filter is active: the count reads "matches / total". */
    filtering?: boolean;
    /** What an empty lane says; quiet drops the dashed box. Null shows nothing (the board says it). */
    empty: { title: string; text: string; quiet?: boolean } | null;
    /** While peeking at dependencies (hold r): the anchor and the marks for the board. */
    peek?: PeekView | null;
    /** While peeking: relatives of the anchor scrolled out of view in this lane. */
    pill?: { role: PeekRole; count: number; arrows: string; target: string } | null;
  }

  /** The fold chevron's state for a card that heads a group in this lane. */
  function headFold(group: string | null, sub: boolean) {
    const info = group !== null && !sub ? lv.groups.get(group) : undefined;
    return group !== null && info ? { group, ...info } : null;
  }

  const {
    lv,
    now,
    activeId,
    dragId,
    over,
    slot,
    note,
    deferred = null,
    filtering = false,
    empty,
    peek = null,
    pill = null,
  }: Props = $props();
</script>

{#snippet dropSlot()}
  <div class="drop-slot" style:height="{slot?.height ?? 0}px" aria-hidden="true"></div>
{/snippet}

<section
  class="lane"
  class:is-drop-target={over}
  data-lane={lv.lane.key}
  style:--lane-color="var(--lane-{lv.lane.key}, var(--text-subtle))"
  aria-label={lv.lane.name}
>
  <header class="lane-head">
    <span class="lane-dot"></span>
    <h2 class="label">{lv.lane.name}</h2>
    <span
      class="lane-count"
      use:tooltip={{ text: filtering ? `${lv.items.length} matching of ${lv.total}` : null, placement: "bottom" }}
      >{#if filtering}{lv.items.length} / {lv.total}{:else}{lv.items.length}{/if}</span
    >
    {#if pill}
      <!-- The board scrolls the first of them into view (it handles the click by data-peek-jump). -->
      <button
        type="button"
        class="lane-peek"
        data-role={pill.role}
        data-peek-jump={pill.target}
        use:tooltip={{
          text: `${pill.count} related card${pill.count === 1 ? "" : "s"} out of view`,
          placement: "bottom",
        }}
        aria-label="Scroll to {pill.count} related card{pill.count === 1 ? '' : 's'} out of view"
        ><i></i>{pill.count} {pill.arrows}</button
      >
    {/if}
    {#if deferred && (deferred.count > 0 || deferred.shown)}
      <button
        class="lane-chip"
        type="button"
        aria-pressed={deferred.shown}
        use:tooltip={{ text: deferred.shown ? "Hide deferred beads" : "Show deferred beads", placement: "bottom" }}
        onclick={deferred.toggle}
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
          <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" />
          {#if !deferred.shown}<path d="M2.5 13.5 13.5 2.5" />{/if}
        </svg>
        Deferred <b>{deferred.count}</b>
      </button>
    {:else if note}
      <span class="lane-note">{note}</span>
    {/if}
  </header>
  <div class="lane-body">
    {#each lv.visible as row, i (row.kind === "card" ? row.bead.id : row.key)}
      {#if slot && slot.index === i}{@render dropSlot()}{/if}
      {#if row.kind === "card"}
        <Card
          bead={row.bead}
          {now}
          sub={row.sub}
          fold={headFold(row.group, row.sub)}
          tabindex={row.bead.id === activeId ? 0 : -1}
          dragging={row.bead.id === dragId}
          peek={peekState(peek, row.bead.id)}
        />
      {:else}
        <GroupHeader
          parentId={row.parentId}
          flipKey={row.key}
          tabindex={row.key === activeId ? 0 : -1}
          peek={peekState(peek, row.key)}
          fold={{ group: row.group, ...(lv.groups.get(row.group) ?? { count: 0, folded: false }) }}
        />
      {/if}
    {/each}
    {#if slot && slot.index >= lv.visible.length}{@render dropSlot()}{/if}
    {#if lv.items.length === 0 && !slot && empty}
      <div class="lane-empty" class:is-quiet={empty.quiet}><strong>{empty.title}</strong>{empty.text}</div>
    {/if}
  </div>
</section>

<style>
  .lane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--surface-sunken);
    border-radius: var(--radius);
    border-top: var(--lane-rule-width) solid var(--lane-color);
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .lane.is-drop-target {
    box-shadow: inset 0 0 0 1px var(--accent-line);
  }
  .lane-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 42px;
    padding: 9px 10px 7px 14px;
  }
  .lane-head h2 {
    margin: 0;
    color: var(--text);
  }
  .lane-dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-dot);
    background: var(--lane-color);
    flex: none;
  }
  .lane-count {
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .lane-note {
    margin-left: auto;
    padding-right: 4px;
    color: var(--text-subtle);
    font-size: 12px;
  }
  .lane-peek {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 20px;
    padding: 0 7px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    color: var(--text-muted);
    font-size: 11px;
    cursor: pointer;
  }
  .lane-peek i {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-dot);
    background: var(--rel);
  }
  .lane-peek[data-role="blocker"] {
    --rel: var(--rel-blocker);
  }
  .lane-peek[data-role="blocked"] {
    --rel: var(--rel-blocked);
  }
  .lane-peek[data-role="related"] {
    --rel: var(--rel-related);
  }
  .lane-peek + .lane-note,
  .lane-peek + .lane-chip {
    margin-left: 6px;
  }
  .lane-chip {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    color: var(--text-muted);
    font-size: 12px;
    cursor: pointer;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .lane-chip:hover {
    border-color: var(--text-subtle);
    color: var(--text);
  }
  .lane-chip b {
    font-family: var(--font-mono);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  .lane-chip svg {
    width: 13px;
    height: 13px;
  }
  .lane-chip[aria-pressed="false"] {
    border-style: dashed;
    background: none;
  }
  .lane-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: 9px 8px 12px; /* room above the first card for a dependency label */
    scrollbar-width: thin;
    scrollbar-color: var(--border-strong) transparent;
  }
  .lane-empty {
    margin: 4px 0;
    padding: 18px 14px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-card);
    color: var(--text-subtle);
    font-size: 13px;
    text-align: center;
  }
  .lane-empty.is-quiet {
    border-color: transparent;
  }
  .lane-empty.is-quiet strong {
    margin: 0;
    color: var(--text-subtle);
    font-weight: inherit;
  }
  .lane-empty strong {
    display: block;
    margin-bottom: 4px;
    color: var(--text-muted);
    font-weight: var(--strong-weight);
  }
  .drop-slot {
    flex: none;
    border: 1px dashed var(--accent-line);
    border-radius: var(--radius-card);
    background: var(--accent-subtle);
  }
</style>
