<!--
  The bead detail modal: shows the bead `ui.openId` names (see bead/BeadDetail.svelte) and
  registers the modal's keyboard commands. While it is open the key scope is "modal"
  (lib/keys.ts), so j/k/h/l still move through cards and the modal follows.
  The arrow, PageUp/PageDown, Ctrl-d/u, gg/G and Home/End keys scroll the main column instead, and [ and ] jump
  between its sections (bead/SectionIndex.svelte).

  Cmd+F (Ctrl+F off macOS) opens the find bar (bead/FindBar.svelte) over the main column.

  Esc cancels an edit first (EditableText stops it), then a delete confirm, then closes the find bar, then closes.
  The native <dialog> traps focus and puts it back on the card that opened it.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { BeadActions } from "../lib/bead-actions.svelte.ts";
  import { linkToCopy } from "../lib/bead-commands.ts";
  import { copyWithToast, pageBase } from "../lib/copy.ts";
  import { epicOf } from "../lib/bead-info.ts";
  import { getApp } from "../lib/context.ts";
  import { closeFind, findBar } from "../lib/find.svelte.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { scrollDelta, scrollJump } from "../lib/modal-scroll.ts";
  import { requestDelete, requestEdit } from "../lib/modal.svelte.ts";
  import { graphHook } from "../lib/open-graph.ts";
  import { clearFolds } from "../lib/section-folds.svelte.ts";
  import { backBead, closeBead, focusedBeadId, followBead, openBead, ui } from "../lib/ui.svelte.ts";
  import BeadDetail from "./bead/BeadDetail.svelte";
  import FindBar from "./bead/FindBar.svelte";

  const { store, config } = getApp();
  const actions = new BeadActions(store);
  let dialog = $state<HTMLDialogElement>();
  let body = $state<HTMLDivElement>();
  const bead = $derived(ui.openId === null ? undefined : store.beads.get(ui.openId));

  $effect(() => {
    if (!dialog) return;
    if (ui.openId !== null && !dialog.open) dialog.showModal();
    else if (ui.openId === null && dialog.open) dialog.close();
  });

  // Folded sections carry over as j/k move between beads, but not to the next time the modal opens.
  $effect(() => {
    if (ui.openId === null) clearFolds();
  });
  // The find bar closes with the modal; its query is kept for the next Cmd+F.
  $effect(() => {
    if (ui.openId === null) closeFind();
  });

  /** The bead the keys act on: the one shown, else the focused card (or a focused group header's parent). */
  const target = focusedBeadId;
  /** Show a bead for a key; from the board, keep the focus where it is (a header stays focused). */
  const show = (id: string): void => openBead(id, ui.openId === null ? (ui.focusId ?? id) : id);

  /** Scrolls the modal's main column (the description, text sections and relations). False when there is none, so the key keeps its default. */
  function scrollMain(command: string): boolean {
    const main = body?.querySelector<HTMLElement>(".main");
    if (!main) return false;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
    const to = scrollJump(command, main.scrollHeight);
    if (to !== null) {
      main.scrollTo({ top: to, behavior });
      return true;
    }
    const delta = scrollDelta(command, main.clientHeight);
    if (delta === null) return false;
    main.scrollBy({ top: delta, behavior });
    return true;
  }

  onMount(() =>
    registerCommands({
      "modal.back": () => backBead((id) => store.beads.has(id)),
      "modal.epic": () => {
        const epic = bead ? epicOf(bead, store.beads) : null;
        if (!epic) return false;
        followBead(epic.id);
      },
      "modal.scrollDown": () => scrollMain("modal.scrollDown"),
      "modal.scrollUp": () => scrollMain("modal.scrollUp"),
      "modal.halfDown": () => scrollMain("modal.halfDown"),
      "modal.halfUp": () => scrollMain("modal.halfUp"),
      "modal.pageDown": () => scrollMain("modal.pageDown"),
      "modal.pageUp": () => scrollMain("modal.pageUp"),
      "modal.top": () => scrollMain("modal.top"),
      "modal.bottom": () => scrollMain("modal.bottom"),
      "card.edit": () => {
        const id = target();
        if (id === null || !store.beads.has(id)) return false;
        show(id);
        requestEdit(id, "description");
      },
      "card.delete": () => {
        const id = target();
        if (id === null || !store.beads.has(id)) return false;
        show(id);
        requestDelete(id);
      },
    }),
  );
  // The graph around the bead shown, in place of the modal. Only while it is open: on the board,
  // r is the board's (the hovered or focused card).
  onMount(() =>
    registerCommands(
      {
        "card.graph": () => {
          const id = ui.openId;
          if (id === null || !store.beads.has(id)) return false;
          closeBead();
          graphHook.aroundBead(id);
        },
      },
      { when: () => ui.openId !== null },
    ),
  );

  // Copy ID / link for the bead shown, wherever the modal was opened from (the board registers the same commands for a focused card).
  onMount(() =>
    registerCommands(
      {
        "card.copyId": () => {
          const id = ui.openId;
          if (id === null || !store.beads.has(id)) return false;
          void copyWithToast(id, id);
        },
        "card.copyLink": () => {
          const b = bead;
          if (!b) return false;
          void copyWithToast(linkToCopy(b, config.links, pageBase()).url, `link to ${b.id}`);
        },
      },
      { when: () => ui.openId !== null },
    ),
  );

  function refocus(): void {
    body?.focus({ preventScroll: true });
  }

  function onclick(e: MouseEvent): void {
    if (e.target === dialog) {
      closeBead(); // backdrop
      return;
    }
    const open = (e.target as HTMLElement).closest<HTMLElement>("[data-open]")?.dataset["open"];
    if (open) followBead(open); // a bead reference in rendered text
  }

  /** Esc inside a field is handled there; this is Esc on the dialog itself. */
  function oncancel(e: Event): void {
    e.preventDefault();
    if (findBar.open) {
      closeFind();
      refocus();
      return;
    }
    closeBead();
  }
</script>

<dialog class="modal" bind:this={dialog} onclose={closeBead} {onclick} {oncancel} aria-labelledby="bead-modal-title">
  {#if ui.openId !== null}
    {#if bead}
      {#key bead.id}
        <div class="body" bind:this={body} tabindex="-1">
          <BeadDetail {bead} {actions} {refocus} />
        </div>
      {/key}
    {:else}
      <div class="gone">
        <p id="bead-modal-title">{ui.openId} no longer exists.</p>
        {#if ui.history.length > 0}
          <button type="button" onclick={() => backBead((id) => store.beads.has(id))}>Back</button>
        {/if}
        <button type="button" onclick={closeBead}>Close <kbd>Esc</kbd></button>
      </div>
    {/if}
    <FindBar {dialog} onclose={refocus} />
  {/if}
</dialog>

<style>
  .modal {
    width: min(1400px, calc(100vw - 64px));
    max-width: none;
    max-height: calc(100vh - 48px);
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
  }
  @media (max-width: 760px) {
    .modal {
      width: calc(100vw - 24px);
    }
  }
  .modal::backdrop {
    background: var(--scrim);
  }
  .body:focus {
    outline: none;
  }
  .gone {
    padding: 28px;
    color: var(--text-muted);
  }
  .gone button {
    padding: 4px 10px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text);
    cursor: var(--pointer);
  }
</style>
