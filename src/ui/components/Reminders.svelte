<!--
  The stack of reminders to update linked external items. Each stays until dismissed.
  Hidden while the detail modal is open: the modal shows its bead's reminder itself
  (bead/ReminderBanner.svelte), and the modal makes everything behind it inert.
-->
<script lang="ts">
  import { dismissReminder, reminders } from "../lib/reminders.svelte.ts";
  import { openBead, ui } from "../lib/ui.svelte.ts";
</script>

{#if reminders.list.length > 0 && ui.openId === null}
  <section class="stack" aria-label="Reminders">
    {#each reminders.list as r (r.beadId)}
      <div class="item" role="status">
        <p class="text">{r.text}</p>
        <p class="meta">
          <button type="button" class="bead" onclick={() => openBead(r.beadId)}>{r.beadId}</button>
          moved to {r.laneName}
        </p>
        <div class="row">
          <a href={r.url} target="_blank" rel="noopener noreferrer">Open {r.label}</a>
          <button type="button" onclick={() => dismissReminder(r.beadId)}>Dismiss</button>
        </div>
      </div>
    {/each}
  </section>
{/if}

<style>
  .stack {
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: 20;
    display: grid;
    gap: 8px;
    width: min(340px, calc(100vw - 32px));
    max-height: calc(100vh - 96px);
    overflow-y: auto;
  }
  .item {
    padding: 10px 12px;
    border: 1px solid var(--border-strong);
    border-left: 3px solid var(--accent);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    box-shadow: var(--shadow-overlay);
    font-size: 13px;
  }
  p {
    margin: 0;
  }
  .text {
    font-weight: var(--strong-weight);
  }
  .meta {
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 12px;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 8px;
  }
  a {
    color: var(--text);
    text-decoration-color: var(--accent-line);
    text-underline-offset: 2px;
  }
  button {
    padding: 2px 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text);
    cursor: pointer;
    font: inherit;
  }
  button.bead {
    padding: 0;
    border: 0;
    color: var(--text-muted);
    font-family: var(--font-mono);
    text-decoration: underline;
    text-decoration-color: var(--accent-line);
  }
</style>
