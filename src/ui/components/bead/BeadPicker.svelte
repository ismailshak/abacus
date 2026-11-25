<!--
  A find-a-bead box: a text field and the beads it found, one row each (id, title, status). The caller
  searches (searchBeads, lib/relations.ts) and says what choosing a row does. Arrows, Home/End and Enter
  go through listKey; Esc is the caller's (`onescape`). `float` hangs the list under the field instead of
  below it in the flow. Used by the bead modal's links box and the go-to-bead dialog.
-->
<script lang="ts">
  import type { Bead } from "../../../shared/types.ts";
  import { listKey } from "../../lib/list-nav.ts";
  import BeadRef from "./BeadRef.svelte";

  interface Props {
    /** What the field holds. */
    query: string;
    /** The beads to list, best first. */
    results: readonly Bead[];
    onchoose: (bead: Bead) => void;
    onescape: (e: KeyboardEvent) => void;
    /** Names the field for screen readers and is its placeholder. */
    label: string;
    /** Unique per page: ties the field to its list. */
    id: string;
    float?: boolean;
    /** The field is focused for you (a dialog that just opened): mark focus with the border, not the ring. */
    quiet?: boolean;
    /** Shown when there is a query and no results. */
    empty?: string;
  }

  let {
    query = $bindable(),
    results,
    onchoose,
    onescape,
    label,
    id,
    float = false,
    quiet = false,
    empty,
  }: Props = $props();

  let input = $state<HTMLInputElement>();
  let list = $state<HTMLUListElement>();
  let active = $state(0);
  const current = $derived(Math.min(active, results.length - 1));

  /** Put the cursor in the field with its text selected. */
  export function focus(): void {
    input?.focus();
    input?.select();
  }

  // A new query starts from the best match again.
  $effect(() => {
    void query;
    active = 0;
  });

  // The highlighted row stays in view as the arrows move through a long list.
  $effect(() => {
    const i = current;
    if (i >= 0) list?.children[i]?.scrollIntoView({ block: "nearest" });
  });

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === "Escape") return onescape(e);
    const action = listKey(e.key, current, { count: results.length, wrap: true, typing: true });
    if (!action) return;
    e.preventDefault();
    if (action.kind === "move") active = action.to;
    else {
      const pick = results[action.index] ?? results[0];
      if (pick) onchoose(pick);
    }
  }
</script>

<div class="picker" class:float class:quiet>
  <input
    class="control"
    bind:this={input}
    bind:value={query}
    role="combobox"
    aria-expanded={results.length > 0}
    aria-controls="{id}-results"
    aria-activedescendant={results[current] ? `${id}-${results[current].id}` : undefined}
    aria-label={label}
    placeholder={label}
    spellcheck="false"
    autocomplete="off"
    {onkeydown}
  />
  {#if results.length > 0}
    <ul id="{id}-results" bind:this={list} role="listbox">
      {#each results as r, i (r.id)}
        <li id="{id}-{r.id}" role="option" aria-selected={i === current}>
          <button type="button" class:on={i === current} onclick={() => onchoose(r)} tabindex="-1">
            <BeadRef id={r.id} bead={r} />
          </button>
        </li>
      {/each}
    </ul>
  {:else if empty !== undefined}
    <p class="note">{query.trim() === "" ? empty : "No matching beads."}</p>
  {/if}
</div>

<style>
  .picker {
    position: relative;
  }
  .quiet input:focus-visible {
    outline: none;
    border-color: var(--focus);
  }
  ul {
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .float ul {
    position: absolute;
    z-index: 2;
    top: calc(100% + 2px);
    left: 0;
    right: 0;
    max-height: 240px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: var(--surface-overlay);
    box-shadow: var(--shadow-overlay);
  }
  .picker:not(.float) ul {
    max-height: min(420px, 55vh);
    margin-top: 6px;
  }
  button {
    width: 100%;
    padding: 6px 8px;
    border: 0;
    background: none;
    color: var(--text);
    text-align: left;
    cursor: var(--pointer);
  }
  button:hover,
  button.on {
    background: var(--surface-selected);
  }
  .note {
    margin: 8px 4px 2px;
    font-size: 12px;
    color: var(--text-subtle);
  }
</style>
