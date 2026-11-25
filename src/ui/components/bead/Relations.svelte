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
  import BeadPicker from "./BeadPicker.svelte";
  import BeadRef from "./BeadRef.svelte";
  import SectionFold from "./SectionFold.svelte";

  interface Props {
    bead: Bead;
    actions: BeadActions;
  }
  const { bead, actions }: Props = $props();
  const { store } = getApp();

  const children = $derived((store.index.children.get(bead.id) ?? []).flatMap((id) => store.beads.get(id) ?? []));
  const doneCount = $derived(children.filter((c) => c.status === "closed").length);
  const groups = $derived(groupDependencies(bead, store.index));

  let kind = $state<DepKind>("blocked-by");
  let query = $state("");
  const linked = $derived(
    new Set([bead.id, ...groups.flatMap((g) => g.refs.map((r) => r.id)), ...children.map((c) => c.id)]),
  );
  const results = $derived(searchBeads(query, store.beads.values(), linked));

  function add(other: Bead): void {
    query = "";
    void actions.run(addDependency(kind, bead, other.id));
  }

  function onescape(e: KeyboardEvent): void {
    // Esc clears the box first; with it empty, Esc closes the modal.
    if (query === "") return;
    e.preventDefault();
    e.stopPropagation();
    query = "";
  }
</script>

{#snippet row(b: Bead | undefined, id: string, remove?: () => void)}
  <li>
    <button type="button" class="open" onclick={() => followBead(id)}>
      <BeadRef {id} bead={b} />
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
    <BeadPicker bind:query {results} onchoose={add} {onescape} label="Find a bead by id or title" id="dep" float />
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
  .rel > ul > li {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .open {
    flex: 1;
    min-width: 0;
    padding: 5px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text);
    text-align: left;
    cursor: var(--pointer);
  }
  .open:hover {
    background: var(--surface-sunken);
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
</style>
