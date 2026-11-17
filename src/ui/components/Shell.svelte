<script lang="ts">
  import type { Config } from "../../shared/types.ts";
  import { setApp } from "../lib/context.ts";
  import { readUrl, writeUrl } from "../lib/filters.svelte.ts";
  import { createKeyHandler, registerCommands } from "../lib/keyboard.ts";
  import type { BoardStore } from "../lib/store.svelte.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import BeadModal from "./BeadModal.svelte";
  import Board from "./Board.svelte";
  import HelpDialog from "./HelpDialog.svelte";
  import HookToasts from "./HookToasts.svelte";
  import Toasts from "./Toasts.svelte";
  import Tooltip from "./Tooltip.svelte";
  import TopBar from "./TopBar.svelte";

  const { store, config }: { store: BoardStore; config: Config } = $props();
  // svelte-ignore state_referenced_locally
  setApp({ store, config });

  // Search and filters live in the URL query string: restored here, kept in sync below.
  // svelte-ignore state_referenced_locally
  const urlCtx = { me: config.me, bucketPrefix: config.buckets.prefix };
  readUrl(urlCtx);
  $effect(() => writeUrl(urlCtx));

  const onkeydown = createKeyHandler(() => (ui.helpOpen ? "help" : ui.openId !== null ? "modal" : "board"));

  $effect(() =>
    registerCommands({
      "help.toggle": () => {
        ui.helpOpen = !ui.helpOpen;
      },
    }),
  );
</script>

<svelte:window {onkeydown} onpopstate={() => readUrl(urlCtx)} />

<div class="app" data-density={config.board.density}>
  <TopBar />
  <Board />
</div>
<BeadModal />
<HelpDialog />
<HookToasts />
<Toasts />
<Tooltip />

<style>
  .app {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
</style>
