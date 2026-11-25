<!--
  Go to a bead: Cmd+P (Ctrl+P off macOS), type an ID or a title, Enter opens that bead's modal. It searches
  every bead, closed and filtered-out ones included, and never filters the board. Ranking is searchBeads
  (lib/relations.ts), the same as the links picker. Keys typed here stay here: they never reach the board's keymap.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import type { Bead } from "../../shared/types.ts";
  import { getApp } from "../lib/context.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { searchBeads } from "../lib/relations.ts";
  import { followBead, openBead, ui } from "../lib/ui.svelte.ts";
  import BeadPicker from "./bead/BeadPicker.svelte";

  /** Most rows listed: the search stops here so a one-letter query stays cheap to draw. */
  const LIMIT = 50;

  const { store } = getApp();
  let dialog = $state<HTMLDialogElement>();
  let picker = $state<ReturnType<typeof BeadPicker>>();
  let query = $state("");

  const results = $derived(ui.gotoOpen ? searchBeads(query, store.beads.values(), new Set(), LIMIT) : []);

  function show(): void {
    if (!dialog) return;
    if (!ui.gotoOpen) {
      query = "";
      ui.gotoOpen = true;
      dialog.showModal();
    }
    picker?.focus();
  }

  function close(): void {
    ui.gotoOpen = false;
    if (dialog?.open) dialog.close();
  }

  function choose(bead: Bead): void {
    close();
    // From inside the modal this is a jump like following a link, so Back returns to where it was left.
    if (ui.openId !== null) followBead(bead.id);
    else openBead(bead.id);
  }

  function onescape(e: KeyboardEvent): void {
    e.preventDefault();
    close();
  }

  onMount(() => registerCommands({ "bead.goto": show }));
</script>

<!-- Keys typed here stay here: they never reach the board's keymap. -->
<dialog
  class="goto"
  bind:this={dialog}
  aria-label="Go to bead"
  onclose={() => (ui.gotoOpen = false)}
  onclick={(e) => e.target === dialog && close()}
  onkeydown={(e) => e.stopPropagation()}
>
  <BeadPicker
    bind:this={picker}
    bind:query
    {results}
    onchoose={choose}
    {onescape}
    label="Go to a bead by ID or title"
    id="goto"
    quiet
    empty="Type an ID or words from the title, then press Enter to open it."
  />
</dialog>

<style>
  .goto {
    width: min(560px, calc(100vw - 64px));
    margin: 12vh auto 0;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
  }
  .goto::backdrop {
    background: var(--scrim);
  }
</style>
