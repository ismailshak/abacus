<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { getApp } from "../lib/context.ts";

  const { store } = getApp();

  // Quiet when all is well; a short delay before "Saving" avoids flicker on fast writes.
  let showSaving = $state(false);
  $effect(() => {
    if (store.saving === 0) {
      showSaving = false;
      return;
    }
    const t = setTimeout(() => (showSaving = true), 400);
    return () => clearTimeout(t);
  });

  const indicator = $derived.by((): { tone: "warn" | "error" | "busy"; text: string; title: string } | null => {
    if (store.syncError) return { tone: "error", text: "Not syncing", title: store.syncError };
    if (store.connection !== "live")
      return {
        tone: "warn",
        text: store.loaded ? "Reconnecting…" : "Connecting…",
        title: "The live connection to the abacus server is down; changes from elsewhere will appear once it is back.",
      };
    if (showSaving) return { tone: "busy", text: "Saving…", title: "Waiting for bd to finish" };
    return null;
  });
</script>

<span class="sync" role="status" aria-live="polite">
  {#if indicator}
    <span class="pill" data-tone={indicator.tone} use:tooltip={{ text: indicator.title, placement: "bottom" }}
      ><i></i>{indicator.text}</span
    >
  {/if}
</span>

<style>
  .sync {
    display: inline-flex;
    min-width: 0;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-pill);
    color: var(--chrome-muted);
    font-size: 12px;
    white-space: nowrap;
  }
  .pill i {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-dot);
    background: var(--chrome-muted);
  }
  .pill[data-tone="warn"] i {
    background: var(--lane-progress);
  }
  .pill[data-tone="error"] {
    color: var(--danger-text);
  }
  .pill[data-tone="error"] i {
    background: var(--danger-text);
  }
</style>
