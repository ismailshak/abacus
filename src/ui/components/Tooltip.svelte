<!--
  The one tooltip layer, drawn for whatever use:tooltip last showed (lib/tooltip.svelte.ts). A manual
  popover, so it lives in the top layer: lane and modal overflow cannot clip it and it sits above an
  open modal <dialog>. It is hidden and re-shown on every change, which also puts it above a dialog
  opened after it. It is placed after it has been measured, so it never flashes in the wrong spot.
  Sizes are rem, so it follows browser zoom and the root font size.

  What it draws: the spec's `content` snippet when the consumer gave one, else the plain text followed by
  the command's key caps (Shortcut.svelte) when the element has a command. A snippet places the caps
  itself, where its layout wants them. The snippet is visual only: the accessible label is the spec's
  text plus the command's key (see tooltip.svelte.ts). The layer also owns the shared building
  blocks a snippet composes from, so rich tooltips look alike: `.tip-id` (an id, in mono),
  `.tip-url` (a link's address, in mono), `.tip-title` (the main line), `.tip-sub` (a muted secondary
  line) and `.tip-line` (one block line).
-->
<script lang="ts">
  import { tick } from "svelte";
  import { registerCommands } from "../lib/keyboard.ts";
  import { computePosition } from "../lib/tooltip-core.ts";
  import { tip, toggleTooltip } from "../lib/tooltip.svelte.ts";
  import type { Snippet } from "svelte";
  import Shortcut from "./Shortcut.svelte";

  let el = $state<HTMLElement>();
  let x = $state(0);
  let y = $state(0);
  let placed = $state(false);

  // The core keeps `content` opaque; here it is the snippet use:tooltip put there.
  const content = $derived(tip.current?.spec.content as Snippet | undefined);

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
  {#if content}{@render content()}{:else}<span class="tip-text">{tip.current?.spec.text ?? ""}</span
    >{#if tip.current?.spec.command}<Shortcut command={tip.current.spec.command} />{/if}{/if}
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
    /* A theme token: a monospace UI font reads larger, so such a theme can set it down. Rem, to follow zoom. */
    font-size: var(--tip-size);
    line-height: 1.4;
    overflow-wrap: anywhere;
    pointer-events: none;
    visibility: hidden;
  }
  .tip.is-placed {
    visibility: visible;
  }
  /* Plain text can carry several lines. Only the text keeps its newlines: a snippet's template
     whitespace must not turn into blank lines. */
  .tip-text {
    white-space: pre-line;
  }
  /* The default kbd colours are for light surfaces; on the inverted tooltip they would glare. Caps here are
     a faint tint of the tooltip's own text colour. */
  .tip :global(kbd) {
    margin-left: 0.2rem;
    border-color: color-mix(in srgb, var(--toast-text) 35%, transparent);
    background: color-mix(in srgb, var(--toast-text) 14%, transparent);
    color: var(--toast-text);
  }
  /* Building blocks for snippet content. */
  /* A heading line: the title, then the id (or a sub line) pushed to the end. */
  /* The title wraps in its own column; the id keeps the right-hand one, level with the first line. */
  .tip :global(.tip-head) {
    display: flex;
    align-items: baseline;
    gap: 1rem;
  }
  .tip :global(.tip-head > :first-child) {
    flex: 1 1 auto;
    min-width: 0;
  }
  .tip :global(.tip-head .tip-id) {
    flex: none;
    white-space: nowrap;
  }
  /* A hairline between the heading and the body. */
  .tip :global(.tip-rule) {
    margin: 0.35rem 0;
    border-top: 1px solid color-mix(in srgb, var(--toast-text) 20%, transparent);
  }
  /* Label/value rows: a label column, values beside it. Use a <dl> of <dt>/<dd> pairs. */
  .tip :global(.tip-grid) {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.2rem 0.9rem;
    margin: 0;
  }
  .tip :global(.tip-grid dt) {
    color: var(--tip-label-text);
    white-space: nowrap;
  }
  /* A key cap in a label is dimmed as a whole: its border and fill as well as its text. */
  .tip :global(.tip-grid dt kbd) {
    opacity: 0.7;
  }
  .tip :global(.tip-grid dd) {
    margin: 0;
  }
  /* Secondary text inside a line ("· 12 days ago"). */
  .tip :global(.tip-note) {
    opacity: 0.7;
  }
  /* A small label above the body, key caps pushed to its end: <div class="tip-eyebrow"><span>Next ready</span><Shortcut …/></div>. */
  .tip :global(.tip-eyebrow) {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin-bottom: 0.25rem;
  }
  .tip :global(.tip-eyebrow > span) {
    font-size: 0.85em;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--tip-label-text);
  }
  .tip :global(.tip-eyebrow kbd:first-of-type) {
    margin-left: auto;
  }
  /* A small line of facts under a title: an id, then muted notes. */
  .tip :global(.tip-meta) {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 0.5rem;
    font-size: 0.92em;
  }
  .tip :global(.tip-line) {
    display: block;
  }
  .tip :global(.tip-id) {
    font-family: var(--font-mono);
    font-size: 0.92em;
    color: var(--tip-id-text);
  }
  /* A link's address: mono in the tooltip's own text colour, on one line up to about 80 characters
     (the layer's 22rem cap would wrap most URLs) and only wrapping past that or the viewport. */
  .tip:has(:global(.tip-url)) {
    max-width: calc(100vw - 1rem);
  }
  .tip :global(.tip-url) {
    display: block;
    max-width: 80ch;
    font-family: var(--font-mono);
    font-size: 0.92em;
  }
  .tip :global(.tip-title) {
    color: var(--tip-title-text);
    font-weight: 600;
  }
  .tip :global(.tip-sub) {
    display: block;
    opacity: 0.7;
    font-size: 0.92em;
  }
</style>
