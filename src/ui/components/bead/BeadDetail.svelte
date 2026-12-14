<!--
  The content of the bead modal for one bead: title and text on the left, details on the
  right, links to other beads below. The modal keys this on the bead id, so moving to
  another bead (j/k, a link) starts with fresh editing state.
-->
<script lang="ts">
  import type { Bead, TextField } from "../../../shared/types.ts";
  import { BeadActions } from "../../lib/bead-actions.svelte.ts";
  import { getApp } from "../../lib/context.ts";
  import { closeReason, epicOf, shortTitle } from "../../lib/bead-info.ts";
  import { modalRequests } from "../../lib/modal.svelte.ts";
  import { graphHook } from "../../lib/open-graph.ts";
  import { FIELD_LABELS, SECTIONS } from "../../lib/text-edit.ts";
  import { tooltip } from "../../lib/tooltip.svelte.ts";
  import { backBead, closeBead, followBead, ui } from "../../lib/ui.svelte.ts";
  import "./bead.css";
  import Comments from "./Comments.svelte";
  import EditableText from "./EditableText.svelte";
  import CopyId from "../CopyId.svelte";
  import TypeIcon from "../TypeIcon.svelte";
  import MetaPanel from "./MetaPanel.svelte";
  import Relations from "./Relations.svelte";
  import SectionIndex from "./SectionIndex.svelte";

  interface Props {
    bead: Bead;
    actions: BeadActions;
    /** Give keyboard focus back to the modal body (after an edit ends). */
    refocus: () => void;
  }
  const { bead, actions, refocus }: Props = $props();
  const { store } = getApp();
  let main = $state<HTMLDivElement>();

  const isBead = (id: string) => store.beads.has(id);
  const epic = $derived(epicOf(bead, store.beads));
  const reason = $derived(closeReason(bead));
  function showGraph(): void {
    const id = bead.id;
    closeBead();
    graphHook.aroundBead(id);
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
  <div class="main" bind:this={main}>
    <div class="top">
      {#if ui.history.length > 0}
        <button
          type="button"
          class="back btn"
          onclick={() => backBead(isBead)}
          use:tooltip={{ text: "Back to the bead you followed a link from", command: "modal.back" }}>← Back</button
        >
      {/if}
      <CopyId id={bead.id} />
      <span class="type"><TypeIcon type={bead.issue_type} />{bead.issue_type}</span>
      {#if epic}
        {@const e = epic}
        <button
          type="button"
          class="epic"
          onclick={() => followBead(e.id)}
          use:tooltip={{ text: `Open ${e.id}`, command: "modal.epic" }}>in {shortTitle(e.title)}</button
        >
      {/if}
      <button
        type="button"
        class="graph btn"
        onclick={showGraph}
        use:tooltip={{ text: "Show the dependency graph around this bead", command: "card.graph" }}>Graph</button
      >
      <button type="button" class="close btn" onclick={closeBead} aria-label="Close">Esc</button>
    </div>

    <EditableText {bead} field="title" {actions} {isBead} done={refocus} />
    {#if reason}
      <div class="close-reason">
        <span class="label">Close reason</span>
        <p>{reason}</p>
      </div>
    {/if}
    <SectionIndex root={main} />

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

    <Comments {bead} {isBead} />

    <Relations {bead} {actions} />

    <p class="stamps muted">
      Created {fmt(bead.created_at)}{bead.created_by ? ` by ${bead.created_by}` : ""} · Updated {fmt(
        bead.updated_at,
      )}{bead.closed_at ? ` · Closed ${fmt(bead.closed_at)}` : ""}
    </p>
  </div>
  <MetaPanel {bead} {actions} />
</div>

<style>
  .detail {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    height: calc(100vh - 48px);
    min-height: 0;
  }
  .main {
    /* The section index bleeds into this padding to span the column. */
    --main-pad-x: 36px;
    --main-pad-top: 18px;
    min-width: 0;
    /* --tail-space is set by SectionIndex so the last section can scroll up under the index. */
    padding: var(--main-pad-top) var(--main-pad-x) max(48px, var(--tail-space, 0px));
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
  /* The parent epic: reads as a label, acts as a link (followBead, so Back returns here). */
  .epic {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .epic:hover {
    color: var(--text);
    text-decoration: underline;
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
  .close {
    height: 24px;
    padding: 0 8px;
    color: var(--text-subtle);
  }
  .close-reason {
    margin: 8px 0 4px;
    padding: 10px 14px;
    border-left: 3px solid var(--accent-line);
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
  }
  .close-reason p {
    margin: 4px 0 0;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .adders {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 28px;
  }
  .stamps {
    margin: 40px 0 0;
    font-size: 12px;
  }
  @media (max-width: 760px) {
    .detail {
      grid-template-columns: minmax(0, 1fr);
      overflow-y: auto;
    }
    .main {
      --main-pad-x: 20px;
    }
  }
</style>
