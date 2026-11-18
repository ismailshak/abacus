<!--
  The popover a card's link marker opens when it holds several links: a heading and one row per
  link. Like the theme menu it is a listbox: focus stays on the list, j/k or the arrow keys move
  the active row, Enter opens it, Esc, Tab away, a click outside or a scroll closes the popover.
  It is position: fixed under the marker, so lane scrolling never clips it.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { openExternal } from "../lib/external.ts";
  import { linkMenu } from "../lib/link-menu.svelte.ts";

  let wrapEl = $state<HTMLElement>();
  let listEl = $state<HTMLElement>();
  let active = $state(0);

  const menu = $derived(linkMenu.open);

  $effect(() => {
    if (!menu) return;
    active = 0;
    void tick().then(() => listEl?.focus());
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrapEl?.contains(e.target) && !menu.returnTo?.contains(e.target)) close(false);
    };
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && wrapEl?.contains(e.target))) close(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  });

  function close(refocus: boolean): void {
    const to = linkMenu.open?.returnTo ?? null;
    linkMenu.open = null;
    // The marker is not a tab stop, so focus goes back to the card that holds it.
    if (refocus) (to?.closest<HTMLElement>("[data-id]") ?? to)?.focus();
  }

  function choose(i: number): void {
    const link = menu?.links[i];
    if (!link) return;
    close(true);
    openExternal(link.url);
  }

  function onkeydown(e: KeyboardEvent): void {
    // Keys inside the popover never reach the board's keymap.
    e.stopPropagation();
    if (!menu || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const last = menu.links.length - 1;
    switch (e.key) {
      case "ArrowDown":
      case "j":
        e.preventDefault();
        active = Math.min(last, active + 1);
        return;
      case "ArrowUp":
      case "k":
        e.preventDefault();
        active = Math.max(0, active - 1);
        return;
      case "Home":
        e.preventDefault();
        active = 0;
        return;
      case "End":
        e.preventDefault();
        active = last;
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        choose(active);
        return;
      case "Escape":
        e.preventDefault();
        close(true);
        return;
    }
  }

  function onfocusout(e: FocusEvent): void {
    if (!(e.relatedTarget instanceof Node && wrapEl?.contains(e.relatedTarget))) close(false);
  }
</script>

{#if menu}
  <div
    class="pop"
    bind:this={wrapEl}
    style:top="{menu.top}px"
    style:right="{Math.max(8, window.innerWidth - menu.right)}px"
  >
    <div class="pop-title">{menu.title}</div>
    <div
      class="pop-list"
      role="listbox"
      tabindex="0"
      aria-label={menu.title}
      aria-activedescendant="link-menu-{active}"
      bind:this={listEl}
      {onkeydown}
      {onfocusout}
    >
      {#each menu.links as link, i (link.url)}
        <div
          id="link-menu-{i}"
          class="row"
          class:is-active={i === active}
          role="option"
          aria-selected={i === active}
          tabindex="-1"
          title={link.url}
          onpointermove={() => (active = i)}
          onclick={() => choose(i)}
          onkeydown={() => {}}
        >
          <span class="row-label">{link.label}</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <path d="M9 3h4v4M13 3 7.5 8.5M6 4H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-2" />
          </svg>
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .pop {
    position: fixed;
    z-index: 40;
    min-width: 180px;
    max-width: 320px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
    animation: pop-in var(--dur-fast) var(--ease-out);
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
  .pop-title {
    padding: 8px 10px 2px;
    color: var(--text-subtle);
    font-family: var(--font-label);
    font-size: 10.5px;
    font-weight: var(--label-weight);
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
  }
  .pop-list {
    max-height: min(320px, 60vh);
    overflow-y: auto;
    padding: 4px;
    scrollbar-width: var(--scrollbar-width);
    scrollbar-color: var(--scrollbar-color);
  }
  .pop-list:focus {
    outline: none;
  }
  .pop-list:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
    border-radius: var(--radius);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 4px 8px;
    border-radius: var(--radius-control);
    color: var(--text);
    font-size: 13px;
    cursor: var(--pointer);
  }
  .row.is-active {
    background: var(--surface-selected);
  }
  .row-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row svg {
    flex: none;
    width: 12px;
    height: 12px;
    margin-left: auto;
    color: var(--text-subtle);
  }
</style>
