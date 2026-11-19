<!--
  Children and dependencies of the bead in the modal. Clicking a related bead opens it.
-->
<script lang="ts">
  import type { Bead } from "../../../shared/types.ts";
  import type { BeadActions } from "../../lib/bead-actions.svelte.ts";
  import { getApp } from "../../lib/context.ts";
  import {
    addDependency,
    DEP_KINDS,
    groupDependencies,
    removeDependency,
    searchBeads,
    type DepKind,
  } from "../../lib/relations.ts";
  import { isFolded } from "../../lib/section-folds.svelte.ts";
  import { followBead } from "../../lib/ui.svelte.ts";
  import SectionFold from "./SectionFold.svelte";

  interface Props {
    bead: Bead;
    actions: BeadActions;
  }
  const { bead, actions }: Props = $props();
  const { store, config } = getApp();

  const children = $derived((store.index.children.get(bead.id) ?? []).flatMap((id) => store.beads.get(id) ?? []));
  const doneCount = $derived(children.filter((c) => c.status === "closed").length);
  const groups = $derived(groupDependencies(bead, store.index));
  const statusName = (s: string) => config.statusNames[s] ?? s;

  let kind = $state<DepKind>("blocked-by");
  let query = $state("");
  let active = $state(0);
  const linked = $derived(
    new Set([bead.id, ...groups.flatMap((g) => g.refs.map((r) => r.id)), ...children.map((c) => c.id)]),
  );
  const results = $derived(searchBeads(query, store.beads.values(), linked));

  function add(other: Bead): void {
    query = "";
    active = 0;
    void actions.run(addDependency(kind, bead, other.id));
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = results.length;
      if (n > 0) active = (active + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = results[active] ?? results[0];
      if (pick) add(pick);
    } else if (e.key === "Escape" && query !== "") {
      e.preventDefault();
      e.stopPropagation();
      query = "";
    }
  }
</script>

{#snippet row(b: Bead | undefined, id: string, remove?: () => void)}
  <li>
    <button type="button" class="open" onclick={() => followBead(id)}>
      <span class="id">{id}</span>
      <span class="t">{b?.title ?? "(unknown bead)"}</span>
      {#if b}<span class="st" data-closed={b.status === "closed"}>{statusName(b.status)}</span>{/if}
    </button>
    {#if remove}
      <button type="button" class="rm" aria-label="Remove link to {id}" onclick={remove}>×</button>
    {/if}
  </li>
{/snippet}

{#if children.length > 0}
  <section class="rel text-section" class:folded={isFolded("children")} data-section="children">
    <header>
      <h3 class="label"><SectionFold section="children" label="Children" /></h3>
      <span class="muted">{doneCount} of {children.length} done</span>
    </header>
    <progress max={children.length} value={doneCount} aria-label="Children done"></progress>
    <ul>
      {#each children as c (c.id)}{@render row(c, c.id)}{/each}
    </ul>
  </section>
{/if}

<section class="rel text-section" class:folded={isFolded("dependencies")} data-section="dependencies">
  <header><h3 class="label"><SectionFold section="dependencies" label="Dependencies" /></h3></header>
  {#each groups as g (g.label)}
    <h4>{g.label}</h4>
    <ul>
      {#each g.refs as r (r.id + r.type + r.incoming)}
        {@render row(store.beads.get(r.id), r.id, () => void actions.run(removeDependency(bead, r)))}
      {/each}
    </ul>
  {:else}
    <p class="muted none">No dependencies.</p>
  {/each}

  <div class="add">
    <select class="control kind" aria-label="Dependency type" bind:value={kind}>
      {#each DEP_KINDS as k (k.kind)}<option value={k.kind}>{k.label}</option>{/each}
    </select>
    <div class="search">
      <input
        class="control"
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls="dep-results"
        aria-label="Find a bead to link"
        placeholder="Find a bead by id or title"
        bind:value={query}
        oninput={() => (active = 0)}
        onkeydown={onKeydown}
      />
      {#if results.length > 0}
        <ul id="dep-results" class="results" role="listbox">
          {#each results as r, i (r.id)}
            <li role="option" aria-selected={i === active}>
              <button type="button" class:on={i === active} onclick={() => add(r)} tabindex="-1">
                <span class="id">{r.id}</span>
                <span class="t">{r.title}</span>
                <span class="st" data-closed={r.status === "closed"}>{statusName(r.status)}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</section>

<style>
  h4 {
    margin: 10px 0 4px;
    font-size: 12px;
    font-weight: var(--strong-weight);
    color: var(--text-muted);
  }
  .muted {
    font-size: 12px;
  }
  .none {
    margin: 0 0 8px;
  }
  progress {
    display: block;
    width: 100%;
    height: 4px;
    margin-bottom: 8px;
    accent-color: var(--accent);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rel > ul > li,
  .rel ul:not(.results) > li {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .open {
    display: flex;
    flex: 1;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    padding: 5px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text);
    font-size: 13px;
    text-align: left;
    cursor: var(--pointer);
  }
  .open:hover {
    background: var(--surface-sunken);
  }
  .id {
    flex: none;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-muted);
  }
  .t {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .st {
    flex: none;
    font-size: 11.5px;
    color: var(--text-subtle);
  }
  .st[data-closed="true"] {
    text-decoration: line-through;
  }
  .rm {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    cursor: var(--pointer);
  }
  .rm:hover {
    color: var(--danger-text);
  }
  .add {
    display: grid;
    grid-template-columns: 130px minmax(0, 1fr);
    gap: 6px;
    margin-top: 12px;
  }
  .search {
    position: relative;
  }
  .results {
    position: absolute;
    z-index: 2;
    top: calc(100% + 2px);
    left: 0;
    right: 0;
    max-height: 240px;
    overflow-y: auto;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: var(--surface-overlay);
    box-shadow: var(--shadow-overlay);
  }
  .results button {
    display: flex;
    align-items: baseline;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    background: none;
    color: var(--text);
    font-size: 13px;
    text-align: left;
    cursor: var(--pointer);
  }
  .results button:hover,
  .results button.on {
    background: var(--surface-selected);
  }
</style>
