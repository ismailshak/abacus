<!--
  A bead id that copies itself to the clipboard on click (or Enter/Space, being a button).
  A small mono chip with a copy icon; for about a second after copying it shows a check and
  reads "Copied". A failed
  copy raises an error toast. Clicks stop here so they never reach a surrounding card.
-->
<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { copyText } from "../lib/clipboard.ts";
  import { showToast } from "../lib/toasts.svelte.ts";

  interface Props {
    id: string;
  }
  const { id }: Props = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy(e: MouseEvent): Promise<void> {
    e.stopPropagation();
    if (!(await copyText(id))) {
      showToast(`Could not copy ${id}`, { tone: "error" });
      return;
    }
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 1200);
  }
</script>

<button
  type="button"
  class="copy-id"
  class:copied
  use:tooltip={copied ? null : "Click to copy"}
  aria-label="Copy {id}"
  onclick={copy}
>
  <span>{copied ? "Copied" : id}</span>
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.3"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#if copied}
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
    {:else}
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    {/if}
  </svg>
</button>
<span class="sr-only" aria-live="polite">{copied ? `Copied ${id}` : ""}</span>

<style>
  .copy-id {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 0;
    padding: 1px 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-tag);
    background: var(--surface-sunken);
    font: inherit;
    font-family: var(--font-mono);
    color: var(--text-muted);
    cursor: var(--pointer);
    transition:
      color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out);
  }
  .copy-id svg {
    width: 12px;
    height: 12px;
    flex: none;
    opacity: 0.7;
  }
  .copy-id:hover {
    color: var(--text);
    border-color: var(--border-strong);
    background: var(--surface-raised);
  }
  .copy-id:hover svg {
    opacity: 1;
  }
  .copy-id:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
    border-radius: var(--radius-tag);
  }
  .copy-id.copied {
    color: var(--accent);
    border-color: var(--accent-line);
    background: var(--accent-subtle);
  }
  .copy-id.copied svg {
    opacity: 1;
  }
</style>
