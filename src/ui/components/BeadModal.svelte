<!--
  PLACEHOLDER bead modal (id + title). w-ao8.6 replaces this file with the real detail
  view. Contract: show the bead `ui.openId` names; close with closeBead() (Esc, backdrop
  click). While it is open the key scope is "modal" (lib/keys.ts), so j/k/h/l/gg/G move
  through cards and the modal follows; register modal-only commands with
  registerCommands from lib/keyboard.ts.
-->
<script lang="ts">
  import { getApp } from "../lib/context.ts";
  import { closeBead, ui } from "../lib/ui.svelte.ts";

  const { store } = getApp();
  let dialog = $state<HTMLDialogElement>();
  const bead = $derived(ui.openId === null ? undefined : store.index.byId.get(ui.openId));

  $effect(() => {
    if (!dialog) return;
    if (ui.openId !== null && !dialog.open) dialog.showModal();
    else if (ui.openId === null && dialog.open) dialog.close();
  });

  function onclick(e: MouseEvent): void {
    if (e.target === dialog) closeBead(); // backdrop
  }
</script>

<dialog class="modal" bind:this={dialog} onclose={closeBead} {onclick} aria-labelledby="bead-modal-title">
  {#if ui.openId !== null}
    <div class="inner">
      <div class="top">
        <span class="id">{ui.openId}</span>
        <button type="button" class="close" onclick={closeBead} aria-label="Close">Esc</button>
      </div>
      <h2 id="bead-modal-title">{bead?.title ?? "This bead no longer exists."}</h2>
    </div>
  {/if}
</dialog>

<style>
  .modal {
    width: min(640px, calc(100vw - 64px));
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
  }
  .modal::backdrop {
    background: var(--scrim);
  }
  .inner {
    padding: 18px 24px 28px;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--text-subtle);
    font-size: 12px;
  }
  .id {
    font-family: var(--font-mono);
    color: var(--text-muted);
  }
  .close {
    padding: 2px 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    font-size: 12px;
    cursor: pointer;
  }
  h2 {
    margin: 10px 0 0;
    font-size: 21px;
    line-height: 1.3;
    font-weight: var(--strong-weight);
  }
</style>
