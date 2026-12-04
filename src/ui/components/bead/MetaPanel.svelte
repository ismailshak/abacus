<!--
  The side column of the bead modal: status, priority, dates, bucket, labels, assignee,
  external links, the claim/close/reopen actions and the delete zone.
-->
<script lang="ts">
  import { bucketsEditable, bucketsOf, isBucketLabel } from "../../../shared/graph.ts";
  import { waitingChipText, waitingPrefixIn } from "../../../shared/waiting.ts";
  import type { Bead } from "../../../shared/types.ts";
  import type { BeadActions } from "../../lib/bead-actions.svelte.ts";
  import { getApp } from "../../lib/context.ts";
  import { impactLines, deletePlan } from "../../lib/delete-plan.ts";
  import { bucketName } from "../../lib/bead-info.ts";
  import { isoDate, localDay } from "../../lib/dates.ts";
  import { linksFor } from "../../lib/links.ts";
  import { modalRequests } from "../../lib/modal.svelte.ts";
  import { startDelete, UNDO_MS } from "../../lib/pending-delete.svelte.ts";
  import { closeBead } from "../../lib/ui.svelte.ts";

  interface Props {
    bead: Bead;
    actions: BeadActions;
  }
  const { bead, actions }: Props = $props();
  const { store, config } = getApp();

  const closed = $derived(bead.status === "closed");
  const statusName = (s: string) => config.statusNames[s] ?? s;
  const statuses = $derived(store.statuses.includes(bead.status) ? store.statuses : [bead.status, ...store.statuses]);
  const editableBuckets = $derived(bucketsEditable(config.buckets));
  const buckets = $derived(bucketsOf(bead, config.buckets));
  const bucketChoices = $derived(
    [...new Set([...Object.keys(config.buckets.names), ...buckets])].sort((a, b) =>
      bucketName(a, config).localeCompare(bucketName(b, config)),
    ),
  );
  const freeLabels = $derived(bead.labels.filter((l) => !isBucketLabel(l, config.buckets)));
  const links = $derived(linksFor(bead, config.links));
  const people = $derived(
    [...new Set([config.me, ...[...store.beads.values()].map((b) => b.assignee ?? "")])].filter((x) => x !== "").sort(),
  );

  let labelDraft = $state("");
  let labelHint = $state("");
  let closeReason = $state("");
  let confirming = $state(false);
  const plan = $derived(deletePlan(bead.id, store.index));

  $effect(() => {
    if (modalRequests.confirmDelete === bead.id) {
      modalRequests.confirmDelete = null;
      confirming = true;
    }
  });

  const run = (m: Parameters<BeadActions["run"]>[0]) => void actions.run(m);

  function setDate(op: "due" | "defer", value: string): void {
    run({ op, id: bead.id, date: value === "" ? null : value });
  }

  function addLabels(): void {
    const words = labelDraft.split(/[\s,]+/).filter((w) => w !== "");
    labelHint = "";
    const bad = words.find((w) => isBucketLabel(w, config.buckets));
    if (bad) {
      labelHint = `"${bad}" is a bucket. Use the Bucket picker.`;
      return;
    }
    const add = words.filter((w) => !bead.labels.includes(w));
    labelDraft = "";
    if (add.length > 0) run({ op: "labels", id: bead.id, add });
  }

  function onAssignee(e: Event): void {
    const value = (e.currentTarget as HTMLInputElement).value.trim();
    if (value !== (bead.assignee ?? "")) run({ op: "assignee", id: bead.id, assignee: value });
  }

  function confirmDelete(): void {
    const id = bead.id;
    confirming = false;
    closeBead();
    startDelete(store, id);
  }
</script>

<aside class="side" aria-label="Details">
  {#if actions.notice && actions.notice.id === bead.id}
    <div class="notice" role="alert">
      <p>{actions.notice.message}</p>
      <div class="notice-row">
        <button type="button" class="btn btn-primary" onclick={() => void actions.retryNotice()}>
          {actions.notice.label}
        </button>
        <button type="button" class="btn" onclick={() => actions.dismissNotice()}>Dismiss</button>
      </div>
    </div>
  {/if}

  <dl class="props">
    <dt class="label"><label for="m-status">Status</label></dt>
    <dd>
      <select
        id="m-status"
        class="control"
        value={bead.status}
        onchange={(e) => run({ op: "status", id: bead.id, status: e.currentTarget.value })}
      >
        {#each statuses as s (s)}<option value={s}>{statusName(s)}</option>{/each}
      </select>
    </dd>

    <dt class="label"><label for="m-priority">Priority</label></dt>
    <dd>
      <select
        id="m-priority"
        class="control"
        value={bead.priority}
        onchange={(e) => run({ op: "priority", id: bead.id, priority: Number(e.currentTarget.value) })}
      >
        {#each config.priorities as name, p (p)}<option value={p}>P{p} {name}</option>{/each}
      </select>
    </dd>

    <dt class="label"><label for="m-assignee">Assignee</label></dt>
    <dd>
      <input
        id="m-assignee"
        class="control"
        list="m-people"
        value={bead.assignee ?? ""}
        placeholder="Unassigned"
        onchange={onAssignee}
        onkeydown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <datalist id="m-people"
        >{#each people as p (p)}<option value={p}></option>{/each}</datalist
      >
    </dd>

    <dt class="label"><label for="m-due">Due</label></dt>
    <dd>
      <input
        id="m-due"
        type="date"
        class="control"
        value={bead.due_at ? isoDate(localDay(bead.due_at) ?? new Date()) : ""}
        onchange={(e) => setDate("due", e.currentTarget.value)}
      />
    </dd>

    <dt class="label"><label for="m-defer">Defer until</label></dt>
    <dd>
      <input
        id="m-defer"
        type="date"
        class="control"
        value={bead.defer_until ? isoDate(localDay(bead.defer_until) ?? new Date()) : ""}
        onchange={(e) => setDate("defer", e.currentTarget.value)}
      />
    </dd>

    <dt class="label">
      {#if editableBuckets}<label for="m-bucket">Bucket</label>{:else}Bucket{/if}
    </dt>
    <dd>
      {#if !editableBuckets}
        <span id="m-bucket"
          >{buckets.length > 0 ? buckets.map((b) => bucketName(b, config)).join(", ") : "No bucket"}</span
        >
      {:else}
        <select
          id="m-bucket"
          class="control"
          value={buckets[0] ?? ""}
          onchange={(e) => {
            if (e.currentTarget.value !== "") run({ op: "bucket", id: bead.id, bucket: e.currentTarget.value });
          }}
        >
          {#if buckets.length === 0}<option value="">No bucket</option>{/if}
          {#each bucketChoices as b (b)}<option value={b}>{bucketName(b, config)}</option>{/each}
        </select>
        {#if buckets.length > 1}
          <p class="hint">Has {buckets.length} buckets; choosing one keeps only that.</p>
        {/if}
      {/if}
    </dd>

    <dt class="label"><label for="m-label">Labels</label></dt>
    <dd>
      <ul class="chips">
        {#each freeLabels as l (l)}
          <li class:waiting={waitingChipText(l, waitingPrefixIn(config.attention)) !== null}>
            <span>{waitingChipText(l, waitingPrefixIn(config.attention)) ?? l}</span>
            <button
              type="button"
              aria-label="Remove label {l}"
              onclick={() => run({ op: "labels", id: bead.id, remove: [l] })}>×</button
            >
          </li>
        {/each}
      </ul>
      <input
        id="m-label"
        class="control"
        placeholder="+ label"
        bind:value={labelDraft}
        onkeydown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addLabels();
          }
        }}
        onblur={addLabels}
      />
      {#if labelHint}<p class="hint" role="status">{labelHint}</p>{/if}
    </dd>

    {#if links.length > 0}
      <dt class="label">Links</dt>
      <dd class="links">
        {#each links as l, i (l.url)}
          <a href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a>{#if i === 0}<kbd>o</kbd>{/if}
        {/each}
      </dd>
    {/if}
  </dl>

  <div class="actions">
    {#if closed}
      <button type="button" class="btn" onclick={() => run({ op: "status", id: bead.id, status: "open" })}>
        Reopen
      </button>
    {:else}
      {#if bead.status !== "in_progress"}
        <button
          type="button"
          class="btn btn-primary"
          onclick={() => run({ op: "status", id: bead.id, status: "in_progress" })}
        >
          Claim
        </button>
      {/if}
      <div class="close-row">
        <input
          class="control"
          aria-label="Close reason"
          placeholder="Reason (optional)"
          bind:value={closeReason}
          onkeydown={(e) => {
            if (e.key === "Enter")
              run({
                op: "status",
                id: bead.id,
                status: "closed",
                ...(closeReason.trim() ? { reason: closeReason.trim() } : {}),
              });
          }}
        />
        <button
          type="button"
          class="btn"
          onclick={() =>
            run({
              op: "status",
              id: bead.id,
              status: "closed",
              ...(closeReason.trim() ? { reason: closeReason.trim() } : {}),
            })}
        >
          Close
        </button>
      </div>
    {/if}
  </div>

  <div class="danger-zone">
    {#if confirming}
      <div class="confirm" role="alertdialog" aria-labelledby="del-title">
        <strong id="del-title">Delete {bead.id}?</strong>
        {#each impactLines(plan) as line (line)}<p>{line}</p>{/each}
        <p class="muted">You get {UNDO_MS / 1000} seconds to undo before it is gone.</p>
        <div class="notice-row">
          <button type="button" class="btn btn-danger" onclick={confirmDelete}>Delete</button>
          <button type="button" class="btn" onclick={() => (confirming = false)}>Cancel</button>
        </div>
      </div>
    {:else}
      <button type="button" class="btn btn-quiet-danger" onclick={() => (confirming = true)}>
        Delete bead <kbd>d</kbd><kbd>d</kbd>
      </button>
    {/if}
  </div>
</aside>

<style>
  .side {
    padding: 18px 20px 24px;
    border-left: 1px solid var(--border);
    background: var(--surface-side);
    overflow-y: auto;
    min-width: 0;
  }
  .props {
    display: grid;
    gap: 4px;
    margin: 0;
  }
  dt {
    margin-top: 10px;
  }
  dd {
    margin: 0;
    min-width: 0;
  }
  .hint {
    margin: 4px 0 0;
    font-size: 11.5px;
    color: var(--text-subtle);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0 0 6px;
    padding: 0;
    list-style: none;
  }
  .chips li {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 2px 1px 8px;
    border-radius: var(--radius-pill);
    background: var(--surface-sunken);
    border: 1px solid var(--border);
    font-size: 12px;
  }
  /* A waiting label (waiting:<name> by default) reads as a person ("waiting on Sam"), like the card's chip. */
  .chips li.waiting {
    color: var(--text-muted);
  }
  .chips li.waiting span::before {
    content: "";
    display: inline-block;
    width: 11px;
    height: 11px;
    margin-right: 5px;
    vertical-align: -1px;
    background: currentColor;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.5'%3E%3Ccircle cx='8' cy='5.5' r='2.6'/%3E%3Cpath d='M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3'/%3E%3C/svg%3E")
      center / contain no-repeat;
  }
  .chips button {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    color: var(--text-subtle);
    cursor: var(--pointer);
  }
  .chips button:hover {
    color: var(--text);
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }
  .links a {
    color: var(--text);
    text-decoration-color: var(--accent-line);
    text-underline-offset: 2px;
  }
  .actions {
    display: grid;
    gap: 8px;
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }
  .close-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px;
  }
  .danger-zone {
    margin-top: 16px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }
  .confirm {
    display: grid;
    gap: 6px;
    padding: 12px;
    border: 1px solid var(--danger-text);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    font-size: 13px;
  }
  .confirm p {
    margin: 0;
  }
</style>
