<!--
  The Big Picture's main area: open epics as a tree. A placeholder for now; w-l71.3 builds the tree here.

  What the tree inherits from this shell:
  - It sits in BigPicture's tree pane, which scrolls on its own above the drawer and sets
    bigPicture.pane = "tree" when anything inside it takes focus.
  - Its keys run in the "tree" scope (lib/keys.ts); `a` there already opens the needs-attention drawer.
  - It sets treeFocus.to (lib/view.svelte.ts) while mounted, so the drawer can hand focus back to the
    row that had it. This placeholder focuses the region itself.
-->
<script lang="ts">
  import { getApp } from "../lib/context.ts";
  import { treeFocus } from "../lib/view.svelte.ts";

  const { store } = getApp();

  let el = $state<HTMLElement>();

  const openEpics = $derived.by(() => {
    let n = 0;
    for (const b of store.beads.values()) if (b.issue_type === "epic" && b.status !== "closed") n++;
    return n;
  });

  $effect(() => {
    treeFocus.to = () => el?.focus({ preventScroll: true });
    return () => {
      treeFocus.to = () => {};
    };
  });
</script>

<section class="epic-tree" bind:this={el} tabindex="-1" aria-label="Epic tree">
  {#if !store.loaded}
    <p class="state">{store.syncError ?? "Loading beads…"}</p>
  {:else}
    <div class="state empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
        <rect x="3" y="3.5" width="7" height="4" rx="1" />
        <rect x="9" y="10" width="7" height="4" rx="1" />
        <rect x="9" y="16.5" width="7" height="4" rx="1" />
        <path d="M6.5 7.5v10.5H9M6.5 12H9" stroke-linecap="round" />
      </svg>
      {#if openEpics === 0}
        <strong>No open epics</strong>
        <span>Epics and the work under them show up here.</span>
      {:else}
        <strong>The epic tree is on its way</strong>
        <span>{openEpics} open {openEpics === 1 ? "epic" : "epics"} will be laid out here with their progress.</span>
      {/if}
    </div>
  {/if}
</section>

<style>
  .epic-tree {
    position: relative;
    min-height: 100%;
  }
  .epic-tree:focus {
    outline: none;
  }
  .state {
    position: absolute;
    inset: 32% 0 auto;
    margin: 0;
    color: var(--text-subtle);
    text-align: center;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 0 24px;
    color: var(--text-muted);
    font-size: 13px;
  }
  .empty svg {
    width: 28px;
    height: 28px;
    margin-bottom: 6px;
    color: var(--text-subtle);
  }
  .empty strong {
    color: var(--text);
    font-size: 14px;
    font-weight: var(--strong-weight);
  }
</style>
