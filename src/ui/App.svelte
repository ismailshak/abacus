<script lang="ts">
  import { onMount } from "svelte";
  import type { ApiError, Config, ConfigResponse, Mutation } from "../shared/types.ts";
  import Shell from "./components/Shell.svelte";
  import { BoardStore } from "./lib/store.svelte.ts";
  import { remindLaneChange } from "./lib/reminders.svelte.ts";
  import { showToast } from "./lib/toasts.svelte.ts";

  type Boot =
    { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; store: BoardStore; config: Config };

  let boot = $state.raw<Boot>({ kind: "loading" });

  /** Errors are undone already; say so quietly, and offer force where bd allows it. */
  function reportError(store: BoardStore, m: Mutation, error: ApiError): void {
    const forced: Mutation | null =
      (error.code === "claimed" || error.code === "blocked") && (m.op === "status" || m.op === "assignee")
        ? { ...m, force: true }
        : null;
    const action = forced
      ? { label: error.code === "claimed" ? "Take over" : "Close anyway", run: () => void store.mutate(forced) }
      : undefined;
    showToast(`${m.id}: ${error.message}`, { tone: "error", ...(action ? { action } : {}) });
  }

  onMount(() => {
    let store: BoardStore | undefined;
    (async () => {
      const res = await fetch("/api/config");
      if (!res.ok) throw new Error(`Could not load the config (HTTP ${res.status})`);
      const { config } = (await res.json()) as ConfigResponse;
      const s: BoardStore = new BoardStore({
        config,
        onError: (m, e) => reportError(s, m, e),
        onLaneChange: (b, lane) => remindLaneChange(b, lane, config.links),
      });
      store = s;
      s.start();
      boot = { kind: "ready", store: s, config };
    })().catch((e: unknown) => {
      boot = { kind: "error", message: e instanceof Error ? e.message : String(e) };
    });
    return () => store?.stop();
  });
</script>

{#if boot.kind === "ready"}
  <Shell store={boot.store} config={boot.config} />
{:else if boot.kind === "error"}
  <p class="boot">{boot.message}</p>
{/if}

<style>
  .boot {
    margin: 2rem;
    color: var(--danger-text);
  }
</style>
