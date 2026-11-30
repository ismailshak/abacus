<script lang="ts">
  import { untrack } from "svelte";
  import type { Config } from "../../shared/types.ts";
  import { anythingDue } from "../lib/attention.ts";
  import { beadFromSearch, withoutBeadParam } from "../lib/bead-commands.ts";
  import { setApp } from "../lib/context.ts";
  import { readUrl, writeUrl } from "../lib/filters.svelte.ts";
  import { warmElk } from "../lib/graph/elk.ts";
  import { graph } from "../lib/graph/graph.svelte.ts";
  import { createKeyHandler, keydownListener, registerCommands, runCommand } from "../lib/keyboard.ts";
  import { isPrintKey, MOD } from "../lib/keys.ts";
  import type { BoardStore } from "../lib/store.svelte.ts";
  import { openBead, openSettings, ui } from "../lib/ui.svelte.ts";
  import { isNative } from "../lib/native.ts";
  import { keyScope } from "../lib/view.ts";
  import {
    attentionDue,
    beadsLoaded,
    bigPicture,
    readView,
    route,
    showAttention,
    showView,
  } from "../lib/view.svelte.ts";
  import BeadModal from "./BeadModal.svelte";
  import DockBadge from "./DockBadge.svelte";
  import GotoDialog from "./GotoDialog.svelte";
  import MenuBar from "./MenuBar.svelte";
  import BigPicture from "./BigPicture.svelte";
  import Board from "./Board.svelte";
  import GraphOverlay from "./graph/GraphOverlay.svelte";
  import HelpDialog from "./HelpDialog.svelte";
  import HookToasts from "./HookToasts.svelte";
  import SettingsDialog from "./SettingsDialog.svelte";
  import LinkMenu from "./LinkMenu.svelte";
  import PopupMenu from "./PopupMenu.svelte";
  import Toasts from "./Toasts.svelte";
  import Tooltip from "./Tooltip.svelte";
  import TopBar from "./TopBar.svelte";

  const { store, config, applyConfig }: { store: BoardStore; config: Config; applyConfig: (next: Config) => void } =
    $props();
  // svelte-ignore state_referenced_locally
  setApp({ store, config, applyConfig });

  // Search and filters live in the URL query string: restored here, kept in sync below.
  // A getter, so a saved `me` applies (config is reactive and updated in place).
  const urlCtx = {
    get me() {
      return config.me;
    },
    get buckets() {
      return config.buckets;
    },
  };
  readUrl(urlCtx);
  $effect(() => writeUrl(urlCtx));
  // Entering the Big Picture opens the drawer only when something is overdue or due soon; before the
  // beads load that can't be told, so the decision waits for them (lib/view.svelte.ts).
  attentionDue.check = () =>
    store.loaded
      ? anythingDue({
          beads: [...store.beads.values()],
          byId: store.index.byId,
          now: Date.now(),
          me: config.me,
          settings: config.attention,
        })
      : null;
  $effect(() => {
    if (store.loaded) untrack(beadsLoaded);
  });
  // The desktop app calls this when its daily digest notification is clicked (main.rs, show_attention).
  if (isNative) window.__abacusShowAttention = showAttention;
  // The view lives in the URL hash (lib/view.ts).
  readView();
  // Start the graph's layout worker while the app is idle, so the first graph opens without the wait.
  $effect(warmElk);

  // A link with ?bead=<id> opens that bead once the beads have loaded; the parameter is then dropped. The
  // desktop app sets the same thing for an abacus://bead/<id> link opened while it runs (main.rs, open_link).
  let deepLink = $state(beadFromSearch(location.search));
  if (isNative) {
    window.__abacusOpenBead = (id) => {
      deepLink = id;
    };
  }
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

  const scopeState = (helpOpen: boolean) => ({
    settingsOpen: ui.settingsOpen,
    helpOpen,
    gotoOpen: ui.gotoOpen,
    modalOpen: ui.openId !== null,
    view: route.view,
    drawerOpen: bigPicture.drawerOpen,
    pane: bigPicture.pane,
    graphOpen: graph.scope !== null,
  });
  // Cmd+P (Ctrl+P off macOS) is "go to bead", never Print. It is cancelled first, in the capture phase and
  // whatever has focus or is open, so Print stays away even when the box cannot open (a dialog is up). Then the
  // command runs as its keys would, which also works from a text field, where the key handler stands aside.
  function onkeydowncapture(e: KeyboardEvent): void {
    if (!isPrintKey(e)) return;
    e.preventDefault();
    runCommand("bead.goto", `${MOD}p`);
  }
  const onkeydown = keydownListener(createKeyHandler(() => keyScope(scopeState(ui.helpOpen))));

  // Remember where help was opened from (key, menu or button alike), so it can lead with that context's keys.
  $effect.pre(() => {
    if (!ui.helpOpen) return;
    ui.helpScope = untrack(() => keyScope(scopeState(false)));
    ui.helpElsewhere = false;
  });

  $effect(() =>
    registerCommands({
      "help.toggle": () => {
        ui.helpOpen = !ui.helpOpen;
      },
      "help.elsewhere": () => {
        ui.helpElsewhere = !ui.helpElsewhere;
      },
      "settings.open": openSettings,
      "view.board": () => showView("board"),
      "view.bigPicture": () => showView("big-picture"),
    }),
  );
</script>

<svelte:window {onkeydowncapture} {onkeydown} {onpopstate} />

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
<GotoDialog />
{#if ui.settingsOpen}<SettingsDialog />{/if}
<HookToasts />
<Toasts />
<LinkMenu />
<PopupMenu />
<Tooltip />
{#if isNative}<DockBadge /><MenuBar />{/if}

<style>
  .app {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
</style>
