<script lang="ts">
  import type { Config } from "../../shared/types.ts";
  import { setApp } from "../lib/context.ts";
  import { createKeyHandler, registerCommands } from "../lib/keyboard.ts";
  import type { BoardStore } from "../lib/store.svelte.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import BeadModal from "./BeadModal.svelte";
  import Board from "./Board.svelte";
  import HelpDialog from "./HelpDialog.svelte";
  import Reminders from "./Reminders.svelte";
  import Toasts from "./Toasts.svelte";
  import TopBar from "./TopBar.svelte";

  const { store, config }: { store: BoardStore; config: Config } = $props();
  // svelte-ignore state_referenced_locally
  setApp({ store, config });

  const onkeydown = createKeyHandler(() => (ui.helpOpen ? "help" : ui.openId !== null ? "modal" : "board"));

  $effect(() =>
    registerCommands({
      "help.toggle": () => {
        ui.helpOpen = !ui.helpOpen;
      },
    }),
  );
</script>

<svelte:window {onkeydown} />

<div class="app" data-density={config.board.density}>
  <TopBar />
  <Board />
</div>
<BeadModal />
<HelpDialog />
<Reminders />
<Toasts />

<style>
  .app {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
</style>
