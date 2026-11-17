<!--
  The one tooltip layer, drawn for whatever use:tooltip last showed (lib/tooltip.svelte.ts). A manual
  popover, so it lives in the top layer: lane and modal overflow cannot clip it and it sits above an
  open modal <dialog>. It is hidden and re-shown on every change, which also puts it above a dialog
  opened after it. It is placed after it has been measured, so it never flashes in the wrong spot.
  Sizes are rem, so it follows browser zoom and the root font size.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { registerCommands } from "../lib/keyboard.ts";
  import { computePosition } from "../lib/tooltip-core.ts";
  import { tip, toggleTooltip } from "../lib/tooltip.svelte.ts";

  let el = $state<HTMLElement>();
  let x = $state(0);
  let y = $state(0);
  let placed = $state(false);

  $effect(() => registerCommands({ "tooltip.show": () => toggleTooltip() }));

  $effect(() => {
    const cur = tip.current;
    if (!el) return;
    placed = false;
    if (el.matches(":popover-open")) el.hidePopover();
    if (!cur) return;
    el.showPopover();
    void tick().then(() => {
      if (!el || tip.current !== cur) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const a = cur.anchor.getBoundingClientRect();
      const t = el.getBoundingClientRect();
      const p = computePosition(
        a,
        { width: t.width, height: t.height },
        { width: window.innerWidth, height: window.innerHeight },
        cur.spec.placement,
        0.5 * rem,
        0.5 * rem,
      );
      x = p.x;
      y = p.y;
      placed = true;
    });
  });
</script>

<div
  class="tip"
  class:is-placed={placed}
  bind:this={el}
  popover="manual"
  role="tooltip"
  style:left="{x}px"
  style:top="{y}px"
>
  {tip.current?.spec.text ?? ""}
</div>

<style>
  .tip {
    position: fixed;
    inset: auto;
    margin: 0;
    width: max-content;
    max-width: min(22rem, calc(100vw - 1rem));
    padding: 0.4rem 0.65rem;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--toast-bg);
    color: var(--toast-text);
    box-shadow: var(--shadow-overlay);
    font-family: var(--font-ui);
    font-size: 0.8125rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
    /* A tooltip can carry several lines (a needs-attention row: title, then epic). */
    white-space: pre-line;
    pointer-events: none;
    visibility: hidden;
  }
  .tip.is-placed {
    visibility: visible;
  }
</style>
