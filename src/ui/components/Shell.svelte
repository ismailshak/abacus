<script lang="ts">
  import type { Config } from "../../shared/types.ts";
  import { beadFromSearch, withoutBeadParam } from "../lib/bead-commands.ts";
  import { setApp } from "../lib/context.ts";
  import { readUrl, writeUrl } from "../lib/filters.svelte.ts";
  import { warmElk } from "../lib/graph/elk.ts";
  import { graph } from "../lib/graph/graph.svelte.ts";
  import { createKeyHandler, registerCommands } from "../lib/keyboard.ts";
  import type { BoardStore } from "../lib/store.svelte.ts";
  import { openBead, ui } from "../lib/ui.svelte.ts";
  import { keyScope } from "../lib/view.ts";
  import { bigPicture, readView, route, showView } from "../lib/view.svelte.ts";
  import BeadModal from "./BeadModal.svelte";
  import BigPicture from "./BigPicture.svelte";
  import Board from "./Board.svelte";
  import GraphOverlay from "./graph/GraphOverlay.svelte";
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
  const urlCtx = { me: config.me, buckets: config.buckets };
  readUrl(urlCtx);
  $effect(() => writeUrl(urlCtx));
  // The view lives in the URL hash (lib/view.ts).
  readView();
  // Start the graph's layout worker while the app is idle, so the first graph opens without the wait.
  $effect(warmElk);

  // A link with ?bead=<id> opens that bead once the beads have loaded; the parameter is then dropped.
  let deepLink = beadFromSearch(location.search);
  $effect(() => {
    if (deepLink === null || !store.loaded) return;
    const id = deepLink;
    deepLink = null;
    if (store.beads.has(id)) openBead(id);
    history.replaceState(history.state, "", `${location.pathname}${withoutBeadParam(location.search)}${location.hash}`);
  });

  function onpopstate(): void {
    readUrl(urlCtx);
    readView();
  }

  const onkeydown = createKeyHandler(() =>
    keyScope({
      helpOpen: ui.helpOpen,
      modalOpen: ui.openId !== null,
      view: route.view,
      drawerOpen: bigPicture.drawerOpen,
      pane: bigPicture.pane,
      graphOpen: graph.scope !== null,
    }),
  );

  $effect(() =>
    registerCommands({
      "help.toggle": () => {
        ui.helpOpen = !ui.helpOpen;
      },
      "view.board": () => showView("board"),
      "view.bigPicture": () => showView("big-picture"),
    }),
  );
</script>

<svelte:window {onkeydown} {onpopstate} />

<div class="app" data-density={config.board.density}>
  <TopBar />
  {#if route.view === "board"}
    <Board />
  {:else}
    <BigPicture />
  {/if}
</div>
{#if graph.scope}<GraphOverlay />{/if}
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
