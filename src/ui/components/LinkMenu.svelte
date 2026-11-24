<!--
  The popover a card's link marker opens when it holds several links: a heading and one row per
  link. Opening a link is an action, so like the pop-up menu it is a menu: focus stays on the
  list, j/k or the arrow keys move the active row, Enter opens it, Esc, Tab away, a click outside
  or a scroll closes the Popover. It is position: fixed under the marker, so lane scrolling never
  clips it.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { openExternal } from "../lib/external.ts";
  import { linkMenu } from "../lib/link-menu.svelte.ts";
  import { listKey } from "../lib/list-nav.ts";
  import Popover from "./Popover.svelte";

  let listEl = $state<HTMLElement>();
  let active = $state(0);

  const menu = $derived(linkMenu.open);

  $effect(() => {
    if (!menu) return;
    active = 0;
    void tick().then(() => listEl?.focus());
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
    if (!menu || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const act = listKey(e.key, active, { count: menu.links.length, vim: true });
    if (!act) return;
    e.preventDefault();
    if (act.kind === "choose") choose(act.index);
    else active = act.to;
  }
</script>

{#if menu}
  <Popover
    anchor={{ top: menu.top, right: menu.right }}
    inside={[menu.returnTo]}
    closeOnScroll
    style="min-width: 180px; max-width: 320px"
    onclose={close}
    {onkeydown}
  >
    <div id="link-menu-title" class="pop-title">{menu.title}</div>
    <div
      class="pop-list"
      role="menu"
      tabindex="0"
      aria-labelledby="link-menu-title"
      aria-activedescendant="link-menu-{active}"
      bind:this={listEl}
    >
      {#each menu.links as link, i (link.url)}
        <div
          id="link-menu-{i}"
          class="row"
          class:is-active={i === active}
          role="menuitem"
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
  </Popover>
{/if}

<style>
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
