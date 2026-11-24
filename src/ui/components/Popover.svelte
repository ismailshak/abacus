<!--
  The popover the filter, theme and link menus open in: the panel's look and pop-in, and what
  closes it. A press outside it (and outside `inside`, such as its trigger), focus moving out of it,
  and Esc close it; with `closeOnScroll`, so do a scroll outside and a window resize. Keys inside it
  never reach the board's keymap. It hangs under its positioned parent from the left ("start") or
  right ("end") edge, or sits fixed with its top-right corner at a viewport point.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { listenOutside } from "../lib/outside.ts";

  interface Props {
    anchor: "start" | "end" | { top: number; right: number };
    /** Elements a press or focus may go to without closing it: its trigger. */
    inside?: (Node | null | undefined)[];
    /** Close on a scroll outside or a resize, for a fixed popover that would drift off its anchor. */
    closeOnScroll?: boolean;
    /** Close it; `restore` (Esc) means put focus back where it was. */
    onclose: (restore: boolean) => void;
    /** Keys other than Esc. */
    onkeydown?: (e: KeyboardEvent) => void;
    /** Sizing, e.g. "width: 280px". */
    style?: string;
    children: Snippet;
  }

  const { anchor, inside = [], closeOnScroll = false, onclose, onkeydown, style, children }: Props = $props();

  let el = $state<HTMLElement>();

  const isInside = (t: EventTarget | null): boolean =>
    t instanceof Node && (!!el?.contains(t) || inside.some((n) => n?.contains(t)));

  $effect(() =>
    listenOutside(isInside, {
      press: () => onclose(false),
      ...(closeOnScroll && { scroll: () => onclose(false), resize: () => onclose(false) }),
    }),
  );

  function keydown(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      onclose(true);
      return;
    }
    onkeydown?.(e);
  }

  function onfocusout(e: FocusEvent): void {
    // Focus went somewhere else on purpose; to nowhere (a click on plain text inside) keeps it open.
    if (e.relatedTarget instanceof Node && !isInside(e.relatedTarget)) onclose(false);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="pop"
  class:is-end={anchor === "end"}
  class:is-fixed={typeof anchor === "object"}
  style:top={typeof anchor === "object" ? `${anchor.top}px` : undefined}
  style:right={typeof anchor === "object" ? `${Math.max(8, window.innerWidth - anchor.right)}px` : undefined}
  {style}
  bind:this={el}
  onkeydown={keydown}
  {onfocusout}
>
  {@render children()}
</div>

<style>
  .pop {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    max-height: min(420px, 70vh);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
    animation: pop-in var(--dur-fast) var(--ease-out);
  }
  .pop.is-end {
    right: 0;
    left: auto;
  }
  .pop.is-fixed {
    position: fixed;
    left: auto;
  }
  @keyframes pop-in {
    from {
      opacity: 0;
      transform: translateY(-3px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pop {
      animation: none;
    }
  }
</style>
