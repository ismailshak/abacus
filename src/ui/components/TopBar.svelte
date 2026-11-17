<script lang="ts">
  import { getApp } from "../lib/context.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import SyncIndicator from "./SyncIndicator.svelte";

  const { store } = getApp();
  const openCount = $derived.by(() => {
    let n = 0;
    for (const b of store.beads.values()) if (b.status !== "closed" && b.issue_type !== "epic") n++;
    return n;
  });
</script>

<header class="topbar">
  <div class="brand">
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1.5" y="1.5" width="17" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.2" />
      <path d="M1.5 7h17M1.5 13h17" stroke="currentColor" stroke-width="1" opacity=".45" />
      <circle cx="5.5" cy="7" r="2" fill="currentColor" />
      <circle cx="9.5" cy="7" r="2" fill="currentColor" />
      <circle cx="14.5" cy="13" r="2" fill="var(--accent-line)" />
    </svg>
    <span class="brand-name">abacus</span>
  </div>
  <span class="divider"></span>
  {#if store.loaded}
    <span class="meta">{openCount} open</span>
  {/if}
  <SyncIndicator />
  <span class="spacer"></span>
  <div class="hints" aria-hidden="true">
    <span><kbd>j</kbd><kbd>k</kbd><kbd>h</kbd><kbd>l</kbd> move</span>
    <span><kbd>H</kbd><kbd>L</kbd> change lane</span>
    <span><kbd>↵</kbd> open</span>
  </div>
  <button class="icon-btn" type="button" title="Keyboard shortcuts (?)" onclick={() => (ui.helpOpen = true)}>?</button>
</header>

<style>
  .topbar {
    flex: none;
    height: 52px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 20px;
    background: var(--chrome-bg);
    color: var(--chrome-text);
    border-bottom: 1px solid var(--chrome-border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .brand svg {
    width: 20px;
    height: 20px;
    flex: none;
  }
  .brand-name {
    font-family: var(--font-label);
    font-weight: var(--strong-weight);
    font-size: 15px;
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
  }
  .divider {
    width: 1px;
    height: 20px;
    background: var(--chrome-border);
  }
  .meta {
    color: var(--chrome-muted);
    font-size: 12px;
    white-space: nowrap;
  }
  .spacer {
    flex: 1;
  }
  .hints {
    display: flex;
    gap: 14px;
    color: var(--chrome-muted);
    font-size: 12px;
    white-space: nowrap;
  }
  .hints kbd {
    margin-right: 3px;
  }
  @media (max-width: 1100px) {
    .hints {
      display: none;
    }
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    min-width: 28px;
    padding: 0 8px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
    background: none;
    color: var(--chrome-muted);
    cursor: pointer;
  }
  .icon-btn:hover {
    color: var(--chrome-text);
  }
</style>
