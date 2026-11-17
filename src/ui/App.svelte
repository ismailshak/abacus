<script lang="ts">
  import type { ApiError, BeadsResponse, ConfigResponse, HealthResponse } from "../shared/types.ts";

  let health = $state<HealthResponse | null>(null);
  let cfg = $state<ConfigResponse | null>(null);
  let loadError = $state<string | null>(null);
  let beads = $state<string>("loading...");

  async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  $effect(() => {
    Promise.all([getJson<HealthResponse>("/api/health"), getJson<ConfigResponse>("/api/config")])
      .then(([h, c]) => {
        health = h;
        cfg = c;
      })
      .catch((e: unknown) => {
        loadError = e instanceof Error ? e.message : String(e);
      });
    fetch("/api/beads")
      .then(async (res) => {
        const body = (await res.json()) as BeadsResponse | { error: ApiError };
        beads = "beads" in body ? `${body.beads.length} loaded` : `unavailable (${body.error.message})`;
      })
      .catch((e: unknown) => {
        beads = `unavailable (${e instanceof Error ? e.message : String(e)})`;
      });
  });
</script>

<h1>abacus</h1>

{#if loadError}
  <p class="status err">API unreachable: {loadError}</p>
{:else if health && cfg}
  <p class="status ok">API reachable (v{health.version})</p>
  <p class="status">Theme: {cfg.theme.name}, beads dir: {cfg.config.beadsDir}</p>
  <p class="status">Beads: {beads}</p>
{:else}
  <p class="status">Connecting...</p>
{/if}
