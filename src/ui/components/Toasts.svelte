<!--
  The single toast. Shown as a manual popover so it sits in the top layer, above an open
  modal dialog; re-shown on each new toast so it stays above dialogs opened later.
-->
<script lang="ts">
  import { dismissToast, toasts } from "../lib/toasts.svelte.ts";

  let el = $state<HTMLElement>();
  let visible = $state(false);

  $effect(() => {
    const t = toasts.current;
    if (!el) return;
    if (t) {
      if (el.matches(":popover-open")) el.hidePopover();
      el.showPopover();
      visible = true;
    } else {
      visible = false;
    }
  });
</script>

<div class="toast" class:is-visible={visible} bind:this={el} popover="manual" role="status" aria-live="polite">
  {#if toasts.current}
    {@const t = toasts.current}
    <span class:error={t.tone === "error"}>{t.message}</span>
    {#if t.action}
      <button
        type="button"
        onclick={() => {
          t.action?.run();
          dismissToast(t.id);
        }}>{t.action.label}</button
      >
    {/if}
    <button type="button" class="x" aria-label="Dismiss" onclick={() => dismissToast(t.id)}>×</button>
    {#if t.drainMs}
      <!-- Decorative: the message already counts down in text. Keyed so each toast restarts it. -->
      {#key t.id}
        <span
          class="drain"
          aria-hidden="true"
          style:--drain-ms="{t.drainMs}ms"
          style:--drain-steps={Math.ceil(t.drainMs / 1000)}
        ></span>
      {/key}
    {/if}
  {/if}
</div>

<style>
  .toast {
    position: fixed;
    inset: auto auto 22px 50%;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    overflow: hidden;
    max-width: min(560px, calc(100vw - 32px));
    padding: 9px 10px 9px 14px;
    border: 0;
    border-radius: var(--radius);
    background: var(--toast-bg);
    color: var(--toast-text);
    box-shadow: var(--shadow-overlay);
    font-size: 13px;
    translate: -50% 12px;
    opacity: 0;
    pointer-events: none;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      translate var(--dur-med) var(--ease-out);
  }
  .toast.is-visible {
    opacity: 1;
    translate: -50% 0;
    pointer-events: auto;
  }
  .error::before {
    content: "";
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 8px;
    border-radius: var(--radius-dot);
    background: var(--danger-text);
    vertical-align: 1px;
  }
  button {
    padding: 3px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--toast-text);
    cursor: var(--pointer);
    font-weight: var(--strong-weight);
  }
  .drain {
    position: absolute;
    inset: auto 0 0 0;
    height: 3px;
    background: var(--toast-text);
    opacity: 0.45;
    transform-origin: left;
    animation: drain var(--drain-ms) linear forwards;
  }
  @keyframes drain {
    to {
      transform: scaleX(0);
    }
  }
  /* No continuous motion: the bar shrinks in one-second steps, matching the text countdown. */
  @media (prefers-reduced-motion: reduce) {
    .drain {
      animation: drain var(--drain-ms) steps(var(--drain-steps)) forwards;
    }
  }
  .x {
    padding: 0 6px;
    font-size: 16px;
    line-height: 1;
    opacity: 0.7;
  }
</style>
