<!-- A bead's pending reminder in the detail modal, until dismissed. -->
<script lang="ts">
  import { dismissReminder, reminders } from "../../lib/reminders.svelte.ts";

  const { beadId }: { beadId: string } = $props();
  const reminder = $derived(reminders.list.find((r) => r.beadId === beadId));
</script>

{#if reminder}
  <div class="banner" role="status">
    <p>{reminder.text}</p>
    <div class="row">
      <a href={reminder.url} target="_blank" rel="noopener noreferrer">Open {reminder.label}</a>
      <button type="button" onclick={() => dismissReminder(beadId)}>Dismiss</button>
    </div>
  </div>
{/if}

<style>
  .banner {
    margin-top: 12px;
    padding: 8px 10px;
    border: 1px solid var(--border-strong);
    border-left: 3px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    font-size: 13px;
  }
  p {
    margin: 0;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 6px;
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
</style>
