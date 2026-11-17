<!--
  The content of the bead modal for one bead: title and text on the left, details on the
  right, links to other beads below. The modal keys this on the bead id, so moving to
  another bead (j/k, a link) starts with fresh editing state.
-->
<script lang="ts">
  import type { Bead, TextField } from "../../../shared/types.ts";
  import { BeadActions } from "../../lib/bead-actions.svelte.ts";
  import { getApp } from "../../lib/context.ts";
  import { epicOf, shortTitle } from "../../lib/bead-info.ts";
  import { modalRequests } from "../../lib/modal.svelte.ts";
  import { FIELD_LABELS, SECTIONS } from "../../lib/text-edit.ts";
  import { openGraph } from "../../lib/graph/graph.svelte.ts";
  import { tooltip } from "../../lib/tooltip.svelte.ts";
  import { closeBead } from "../../lib/ui.svelte.ts";
  import "./bead.css";
  import EditableText from "./EditableText.svelte";
  import CopyId from "../CopyId.svelte";
  import TypeIcon from "../TypeIcon.svelte";
  import MetaPanel from "./MetaPanel.svelte";
  import Relations from "./Relations.svelte";

  interface Props {
    bead: Bead;
    actions: BeadActions;
    /** Give keyboard focus back to the modal body (after an edit ends). */
    refocus: () => void;
  }
  const { bead, actions, refocus }: Props = $props();
  const { store } = getApp();

  const isBead = (id: string) => store.beads.has(id);
  const epic = $derived(epicOf(bead, store.beads));
  // Temporary entry to the dependency graph (w-l71.9) until the board and Big Picture get their own.
  const hasTree = $derived(bead.issue_type === "epic" || (store.index.children.get(bead.id)?.length ?? 0) > 0);
  function showGraph(): void {
    const id = bead.id;
    closeBead();
    openGraph({ kind: "epic", id });
  }
  const sections = $derived(SECTIONS);
  /** Optional sections that are empty stay hidden behind an "add" button until asked for. */
  let shown = $state<Record<string, boolean>>({});
  const visible = (f: { field: Exclude<TextField, "title">; optional: boolean }) =>
    !f.optional || bead[f.field] !== "" || shown[f.field] === true || modalRequests.edit?.field === f.field;
  const hidden = $derived(sections.filter((f) => !visible(f)));

  function fmt(iso: string | null): string {
    return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  }
</script>

<div class="detail">
  <div class="main">
    <div class="top">
      <CopyId id={bead.id} />
      <span class="type"><TypeIcon type={bead.issue_type} />{bead.issue_type}</span>
      {#if epic}<span class="epic">in {shortTitle(epic.title)}</span>{/if}
      {#if hasTree}
        <button
          type="button"
          class="graph btn"
          onclick={showGraph}
          use:tooltip={{ text: "Show this epic's dependency graph" }}>Graph</button
        >
      {/if}
      <button type="button" class="close btn" onclick={closeBead} aria-label="Close">Esc</button>
    </div>

    <EditableText {bead} field="title" {actions} {isBead} done={refocus} />

    {#each sections as f (f.field)}
      {#if visible(f)}
        <EditableText {bead} field={f.field} {actions} {isBead} done={refocus} />
      {/if}
    {/each}

    {#if hidden.length > 0}
      <div class="adders">
        {#each hidden as f (f.field)}
          <button
            type="button"
            class="btn"
            onclick={() => {
              shown[f.field] = true;
              modalRequests.edit = { id: bead.id, field: f.field };
            }}>+ {FIELD_LABELS[f.field]}</button
          >
        {/each}
      </div>
    {/if}

    <Relations {bead} {actions} />

    <p class="stamps muted">
      Created {fmt(bead.created_at)}{bead.created_by ? ` by ${bead.created_by}` : ""} · Updated {fmt(
        bead.updated_at,
      )}{bead.closed_at ? ` · Closed ${fmt(bead.closed_at)}` : ""}{bead.close_reason ? ` (${bead.close_reason})` : ""}
    </p>
  </div>
  <MetaPanel {bead} {actions} />
</div>

<style>
  .detail {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    height: min(820px, calc(100vh - 48px));
    min-height: 0;
  }
  .main {
    min-width: 0;
    padding: 18px 28px 28px;
    overflow-y: auto;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
    font-size: 12px;
    color: var(--text-subtle);
  }
  /* Centre the type icon on the label's text rather than its baseline. */
  .type {
    display: inline-flex;
    align-items: center;
  }
  .graph {
    margin-left: auto;
    height: 24px;
    padding: 0 8px;
  }
  .graph + .close {
    margin-left: 0;
  }
  .close {
    margin-left: auto;
    height: 24px;
    padding: 0 8px;
    color: var(--text-subtle);
  }
  .adders {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 18px;
  }
  .stamps {
    margin: 28px 0 0;
    font-size: 12px;
  }
  @media (max-width: 760px) {
    .detail {
      grid-template-columns: minmax(0, 1fr);
      overflow-y: auto;
    }
  }
</style>
