<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { getApp } from "../lib/context.ts";
  import { boardFocus, filters } from "../lib/filters.svelte.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { ui } from "../lib/ui.svelte.ts";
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
  const openCount = $derived.by(() => {
    let n = 0;
    for (const b of store.beads.values()) if (b.status !== "closed" && b.issue_type !== "epic") n++;
    return n;
  });
</script>

<header class="topbar">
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
  {#if store.loaded}
    <span class="meta">{openCount} open</span>
  {/if}
  <SyncIndicator />
  <div class="search" class:has-value={filters.query !== ""}>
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
  <div class="hints" aria-hidden="true">
    <span><kbd>j</kbd><kbd>k</kbd><kbd>h</kbd><kbd>l</kbd> move</span>
    <span><kbd>H</kbd><kbd>L</kbd> change lane</span>
    <span><kbd>↵</kbd> open</span>
  </div>
  <ThemeMenu />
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
  .meta {
    color: var(--chrome-muted);
    font-size: 12px;
    white-space: nowrap;
  }
  .spacer {
    flex: 1;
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
    cursor: pointer;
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
  .hints kbd {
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
    cursor: pointer;
  }
  .icon-btn:hover {
    color: var(--chrome-text);
  }
  .help {
    gap: 6px;
  }
  .help svg {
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
