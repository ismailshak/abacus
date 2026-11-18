<!--
  Hook results, stacked at the bottom right. A success is a short note that clears itself, with
  the command's last stdout line under it when it printed one (what it did: synced, skipped...);
  a failure stays until dismissed and offers Retry. A manual popover, like Toasts.svelte, so it
  sits in the top layer above an open modal.
-->
<script lang="ts">
  import { failureSummary } from "../lib/hook-runs.ts";
  import { dismissHook, hookRuns, retryHook } from "../lib/hooks.svelte.ts";

  let el = $state<HTMLElement>();

  $effect(() => {
    if (!el) return;
    const open = el.matches(":popover-open");
    if (hookRuns.list.length > 0) {
      if (open) el.hidePopover();
      el.showPopover();
    } else if (open) el.hidePopover();
  });
</script>

<section class="stack" popover="manual" aria-label="Hooks" bind:this={el}>
  {#each hookRuns.list as n (n.runId)}
    {#if n.ok}
      <div class="item ok" role="status">
        <p>Ran "{n.hook}" for {n.beadId}</p>
        {#if n.summary}<p class="summary">{n.summary}</p>{/if}
      </div>
    {:else}
      <div class="item fail" role="alert">
        <p class="title">"{n.hook}" failed for {n.beadId}</p>
        <p class="meta">{failureSummary(n)}</p>
        {#if n.stderr}<pre class="stderr">{n.stderr}</pre>{/if}
        <div class="row">
          <button type="button" disabled={n.retrying} onclick={() => void retryHook(n.runId)}>
            {n.retrying ? "Retrying…" : "Retry"}
          </button>
          <button type="button" onclick={() => dismissHook(n.runId)}>Dismiss</button>
        </div>
      </div>
    {/if}
  {/each}
</section>

<style>
  /* Sized to its notes, not the viewport: the popover UA rule's height and inset are reset
     explicitly, and the notes pack at the bottom at their own height even if the box does grow.
     The box itself lets clicks through, so only the notes block the board behind them. */
  .stack {
    position: fixed;
    inset: auto 16px 16px auto;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    overflow: visible;
    display: none;
    align-content: end;
    gap: 8px;
    width: min(340px, calc(100vw - 32px));
    height: auto;
    max-height: calc(100dvh - 32px);
    pointer-events: none;
  }
  .stack:popover-open {
    display: grid;
  }
  .item {
    pointer-events: auto;
    padding: 10px 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    box-shadow: var(--shadow-overlay);
    font-size: 13px;
  }
  .fail {
    border-left: 3px solid var(--danger-text);
  }
  .ok {
    color: var(--text-muted);
  }
  p {
    margin: 0;
  }
  .summary {
    margin-top: 2px;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .title {
    font-weight: var(--strong-weight);
  }
  .meta {
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 12px;
  }
  .stderr {
    max-height: 5.5em;
    margin: 6px 0 0;
    padding: 4px 6px;
    overflow: auto;
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    font-family: var(--font-mono);
    font-size: 11px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
  }
  button {
    padding: 2px 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text);
    cursor: var(--pointer);
    font: inherit;
  }
  button:disabled {
    cursor: default;
    opacity: 0.6;
  }
</style>
