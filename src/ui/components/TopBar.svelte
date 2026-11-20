<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { getApp } from "../lib/context.ts";
  import { boardFocus, filters } from "../lib/filters.svelte.ts";
  import { hintsFor } from "../lib/hints.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { isNative } from "../lib/native.ts";
  import { openSettings, ui } from "../lib/ui.svelte.ts";
  import { viewScope, type View } from "../lib/view.ts";
  import { bigPicture, route, showView } from "../lib/view.svelte.ts";
  import Shortcut from "./Shortcut.svelte";
  import SyncIndicator from "./SyncIndicator.svelte";
  import ThemeMenu from "./ThemeMenu.svelte";

  const { store } = getApp();

  let searchEl = $state<HTMLInputElement>();

  $effect(() =>
    registerCommands({
      "search.focus": () => {
        if (!searchEl) return false;
        searchEl.focus();
        searchEl.select();
      },
    }),
  );

  /** Typing here never reaches the board's keymap (keyboard.ts skips text inputs), so Enter and Esc are handled here. */
  function onSearchKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      searchEl?.blur();
      boardFocus.to("first");
    } else if (e.key === "Escape") {
      e.preventDefault();
      filters.query = "";
      searchEl?.blur();
      boardFocus.to("current");
    }
  }

  function clearSearch(): void {
    filters.query = "";
    searchEl?.focus();
  }
  const VIEWS: { view: View; label: string; tip: string; command: string }[] = [
    { view: "board", label: "Board", tip: "Show the board", command: "view.board" },
    { view: "big-picture", label: "Big Picture", tip: "Show the big picture", command: "view.bigPicture" },
  ];

  const onBoard = $derived(route.view === "board");
  const hints = $derived(
    hintsFor(viewScope({ view: route.view, drawerOpen: bigPicture.drawerOpen, pane: bigPicture.pane })),
  );

  const openCount = $derived.by(() => {
    let n = 0;
    for (const b of store.beads.values()) if (b.status !== "closed" && b.issue_type !== "epic") n++;
    return n;
  });
</script>

<!-- In the app, the top bar is the title bar: "deep" drags the window from anywhere on it but its controls, and a
     double-click zooms. -->
<header class="topbar" data-tauri-drag-region={isNative ? "deep" : undefined}>
  {#if isNative}
    <span class="divider lights-divider"></span>
  {/if}
  <div class="brand">
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1.5" y="1.5" width="17" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.2" />
      <path d="M1.5 7h17M1.5 13h17" stroke="currentColor" stroke-width="1" opacity=".45" />
      <circle cx="5.5" cy="7" r="2" fill="currentColor" />
      <circle cx="9.5" cy="7" r="2" fill="currentColor" />
      <circle cx="14.5" cy="13" r="2" fill="var(--accent-line)" />
    </svg>
    <span class="brand-name">abacus</span>
  </div>
  <span class="divider"></span>
  <div class="views" role="group" aria-label="View">
    {#each VIEWS as v (v.view)}
      <button
        class="view-btn"
        class:is-selected={route.view === v.view}
        type="button"
        aria-pressed={route.view === v.view}
        use:tooltip={{ text: v.tip, placement: "bottom", command: v.command }}
        onclick={() => showView(v.view)}
      >
        {#if v.view === "board"}
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <rect x="1.75" y="2.5" width="3.5" height="11" rx="1" />
            <rect x="6.25" y="2.5" width="3.5" height="7.5" rx="1" />
            <rect x="10.75" y="2.5" width="3.5" height="9.5" rx="1" />
          </svg>
        {:else}
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <rect x="1.75" y="2" width="5" height="3" rx="0.75" />
            <rect x="6.75" y="6.5" width="7.5" height="3" rx="0.75" />
            <rect x="6.75" y="11" width="7.5" height="3" rx="0.75" />
            <path d="M4.25 5v7.5h2.5M4.25 8h2.5" stroke-linecap="round" />
          </svg>
        {/if}
        <span>{v.label}</span>
      </button>
    {/each}
  </div>
  {#if store.loaded}
    <span class="meta">{openCount} open</span>
  {/if}
  <div class="search" class:has-value={filters.query !== ""} hidden={!onBoard}>
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" />
    </svg>
    <input
      bind:this={searchEl}
      bind:value={filters.query}
      type="search"
      placeholder="Search beads"
      aria-label="Search beads"
      autocomplete="off"
      spellcheck="false"
      onkeydown={onSearchKey}
    />
    {#if filters.query !== ""}
      <button
        class="search-clear"
        type="button"
        use:tooltip={{ text: "Clear search", placement: "bottom" }}
        aria-label="Clear search"
        onclick={clearSearch}
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <path d="m4.5 4.5 7 7m0-7-7 7" />
        </svg>
      </button>
    {:else}
      <kbd aria-hidden="true">/</kbd>
    {/if}
  </div>
  <span class="spacer"></span>
  <SyncIndicator />
  <div class="hints" aria-hidden="true">
    {#each hints as h (h.label)}
      <span
        ><Shortcut keys={h.keys} />
        {h.label}</span
      >
    {/each}
  </div>
  <ThemeMenu />
  <button
    class="icon-btn"
    type="button"
    aria-label="Settings"
    use:tooltip={{ text: "Settings", placement: "bottom", command: "settings.open" }}
    onclick={openSettings}
  >
    <!-- A cog, not sliders: the abacus logo already reads as sliders. Drawn on a 24px grid, so the stroke is 1.2 × 1.5. -->
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
      />
      <circle cx="12" cy="12" r="3" />
    </svg>
  </button>
  <button
    class="icon-btn help"
    type="button"
    aria-label="Keyboard shortcuts"
    use:tooltip={{ text: "Keyboard shortcuts", placement: "bottom", command: "help.toggle" }}
    onclick={() => (ui.helpOpen = true)}
  >
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
      <rect x="1.5" y="4" width="13" height="8.5" rx="1.5" />
      <path d="M4 6.75h.01M6.5 6.75h.01M9 6.75h.01M11.5 6.75h.01M5 10h6" stroke-linecap="round" />
    </svg>
    <kbd aria-hidden="true">?</kbd>
  </button>
</header>

<style>
  .topbar {
    flex: none;
    height: 52px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 20px;
    background: var(--chrome-bg);
    color: var(--chrome-text);
    border-bottom: 1px solid var(--chrome-border);
  }
  /* Room for the traffic lights, which main.rs puts at x 20 and spread to about x 74, then a divider between them
     and the brand. Both go in full screen, where the traffic lights hide. */
  :global(html.native:not(.fullscreen)) .topbar {
    padding-left: 88px;
  }
  :global(html.fullscreen) .lights-divider {
    display: none;
  }
  /* Double-clicking the bar to zoom mustn't select its text. The search box keeps normal selection. */
  :global(html.native) .topbar {
    -webkit-user-select: none;
    user-select: none;
  }
  :global(html.native) .topbar input {
    -webkit-user-select: text;
    user-select: text;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .brand svg {
    width: 20px;
    height: 20px;
    flex: none;
  }
  .brand-name {
    font-family: var(--font-label);
    font-weight: var(--strong-weight);
    font-size: 15px;
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
  }
  .divider {
    width: 1px;
    height: 20px;
    background: var(--chrome-border);
  }
  .views {
    display: flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
  }
  .view-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 10px 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--chrome-muted);
    font-size: 12.5px;
    white-space: nowrap;
    cursor: var(--pointer);
    transition:
      color var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }
  .view-btn:hover {
    color: var(--chrome-text);
  }
  .view-btn:focus-visible {
    outline-offset: 0;
  }
  /* Chrome tokens only: a theme can keep the chrome light while the board goes dark. */
  .view-btn.is-selected {
    background: var(--chrome-border);
    color: var(--chrome-text);
  }
  .view-btn svg {
    flex: none;
    width: 14px;
    height: 14px;
  }
  .meta {
    color: var(--chrome-muted);
    font-size: 12px;
    white-space: nowrap;
  }
  .spacer {
    flex: 1;
  }
  .search[hidden] {
    display: none;
  }
  .search {
    position: relative;
    display: flex;
    align-items: center;
    flex: 0 1 320px;
    min-width: 160px;
    height: 30px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--chrome-muted);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .search:focus-within {
    border-color: var(--focus);
    box-shadow: 0 0 0 1px var(--focus);
  }
  .search > svg {
    position: absolute;
    left: 9px;
    width: 14px;
    height: 14px;
    pointer-events: none;
  }
  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 30px 0 30px;
    border: 0;
    background: none;
    color: var(--chrome-text);
    font-size: 13px;
    outline: none;
  }
  .search input::placeholder {
    color: var(--chrome-muted);
  }
  .search input::-webkit-search-cancel-button {
    display: none;
  }
  .search kbd {
    position: absolute;
    right: 6px;
    pointer-events: none;
  }
  .search:focus-within kbd {
    opacity: 0;
  }
  .search-clear {
    position: absolute;
    right: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--chrome-muted);
    cursor: var(--pointer);
  }
  .search-clear:hover {
    color: var(--chrome-text);
  }
  .search-clear svg {
    width: 12px;
    height: 12px;
  }
  .hints {
    display: flex;
    gap: 14px;
    color: var(--chrome-muted);
    font-size: 12px;
    white-space: nowrap;
  }
  .hints :global(kbd) {
    margin-right: 3px;
  }
  @media (max-width: 1100px) {
    .hints {
      display: none;
    }
  }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    min-width: 28px;
    padding: 0 8px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
    background: none;
    color: var(--chrome-muted);
    cursor: var(--pointer);
  }
  .icon-btn:hover {
    color: var(--chrome-text);
  }
  .help {
    gap: 6px;
  }
  .icon-btn svg {
    width: 16px;
    height: 16px;
  }
  .help kbd {
    min-width: 0;
    padding: 0 4px;
    font-size: 10px;
    line-height: 13px;
  }
</style>
