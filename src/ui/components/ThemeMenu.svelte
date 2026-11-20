<!--
  The theme switcher: a top-bar button and a popover listing the available themes and a
  light / dark / system choice. Like the filter menus it is a listbox: focus stays on the
  list, j/k or the arrow keys move the active row, Enter picks it, Esc, Tab away or a click
  outside closes it. The scheme row is one segment: h/l or left/right move within it.
-->
<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { tick } from "svelte";
  import { SCHEMES, type Scheme } from "../../shared/theme-choice.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import {
    clearBrowserChoice,
    cycleScheme,
    effectiveScheme,
    effectiveTheme,
    initThemeChoice,
    setScheme,
    setTheme,
    themeChoice,
    themeLabel,
  } from "../lib/theme-choice.svelte.ts";

  let wrapEl = $state<HTMLElement>();
  let triggerEl = $state<HTMLButtonElement>();
  let listEl = $state<HTMLElement>();
  /** Index over the "Use default" row (when this browser has its own theme), the theme rows, then the scheme segments. */
  let active = $state(0);
  let returnTo: HTMLElement | null = null;

  const open = $derived(themeChoice.menuOpen);
  const themeCount = $derived(themeChoice.themes.length);
  /** 1 while the "Use default" row is shown above the themes, else 0. */
  const lead = $derived(themeChoice.theme !== null ? 1 : 0);
  const total = $derived(lead + themeCount + SCHEMES.length);

  $effect(() => {
    void initThemeChoice();
  });

  $effect(() =>
    registerCommands({
      "theme.menu": () => {
        themeChoice.menuOpen = !themeChoice.menuOpen;
      },
      "theme.scheme": () => cycleScheme(),
    }),
  );

  $effect(() => {
    if (!open) return;
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void tick().then(() => {
      const sel = themeChoice.themes.findIndex((t) => t.name === effectiveTheme());
      active = sel >= 0 ? lead + sel : 0;
      listEl?.focus();
    });
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrapEl?.contains(e.target)) themeChoice.menuOpen = false;
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  });

  function close(restore: boolean): void {
    themeChoice.menuOpen = false;
    if (!restore) return;
    const back = returnTo;
    returnTo = null;
    if (back && back.isConnected && back !== document.body) back.focus();
    else triggerEl?.focus();
  }

  function choose(i: number): void {
    active = i;
    if (i < lead) {
      clearBrowserChoice("theme");
      // The row above the themes is gone now: stay on the theme that applies.
      active = Math.max(
        0,
        themeChoice.themes.findIndex((t) => t.name === effectiveTheme()),
      );
    } else if (i < lead + themeCount) {
      const t = themeChoice.themes[i - lead];
      if (t) setTheme(t.name);
      // Choosing a non-default theme adds the row above; keep the highlight on the row just picked.
      active = (themeChoice.theme !== null ? 1 : 0) + (i - lead);
    } else {
      const s = SCHEMES[i - lead - themeCount];
      if (s) setScheme(s);
    }
  }

  function move(to: number): void {
    active = Math.max(0, Math.min(total - 1, to));
  }

  function onkeydown(e: KeyboardEvent): void {
    // Keys inside the popover never reach the board's keymap.
    e.stopPropagation();
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const inSchemes = active >= lead + themeCount;
    switch (e.key) {
      case "ArrowDown":
      case "j":
        e.preventDefault();
        move(active + 1);
        return;
      case "ArrowUp":
      case "k":
        e.preventDefault();
        move(inSchemes && themeCount > 0 ? lead + themeCount - 1 : active - 1);
        return;
      case "ArrowLeft":
      case "h":
        if (!inSchemes) return;
        e.preventDefault();
        move(Math.max(lead + themeCount, active - 1));
        return;
      case "ArrowRight":
      case "l":
        if (!inSchemes) return;
        e.preventDefault();
        move(active + 1);
        return;
      case "Home":
        e.preventDefault();
        move(0);
        return;
      case "End":
        e.preventDefault();
        move(total - 1);
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        choose(active);
        return;
      case "Escape":
      case "t":
        e.preventDefault();
        close(true);
        return;
    }
  }

  function onfocusout(e: FocusEvent): void {
    if (e.relatedTarget instanceof Node && !wrapEl?.contains(e.relatedTarget)) themeChoice.menuOpen = false;
  }

  const schemeLabel: Record<Scheme, string> = { light: "Light", dark: "Dark", system: "System" };
</script>

<div class="menu" bind:this={wrapEl}>
  <button
    bind:this={triggerEl}
    class="icon-btn"
    class:is-open={open}
    type="button"
    aria-label="Theme"
    aria-haspopup="listbox"
    aria-expanded={open}
    use:tooltip={{ text: "Theme", placement: "bottom", command: "theme.menu" }}
    onclick={() => (themeChoice.menuOpen = !open)}
  >
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
      <path
        d="M8 1.75a6.25 6.25 0 1 0 0 12.5c.9 0 1.4-.6 1.4-1.25 0-.9-.65-1.1-.65-1.85 0-.7.55-1.15 1.25-1.15h1.5a2.5 2.5 0 0 0 2.5-2.5C14 4.3 11.3 1.75 8 1.75Z"
        stroke-linejoin="round"
      />
      <path d="M4.75 8.25h.01M6 5.25h.01M9.5 4.75h.01" stroke-linecap="round" stroke-width="1.6" />
    </svg>
  </button>
  {#if open}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="pop" {onkeydown} {onfocusout}>
      <div
        bind:this={listEl}
        class="pop-list"
        role="listbox"
        tabindex="0"
        aria-label="Theme"
        aria-activedescendant="theme-opt-{active}"
      >
        {#if lead > 0}
          <button
            id="theme-opt-0"
            class="row"
            class:is-active={active === 0}
            type="button"
            role="option"
            tabindex="-1"
            aria-selected="false"
            onpointerdown={(e) => e.preventDefault()}
            onpointermove={() => (active = 0)}
            onclick={() => choose(0)}
          >
            <span class="check" aria-hidden="true"></span>
            <span class="row-label">Use default ({themeLabel(themeChoice.defaultTheme)})</span>
          </button>
        {/if}
        {#each themeChoice.themes as t, k (t.name)}
          {@const i = lead + k}
          <button
            id="theme-opt-{i}"
            class="row"
            class:is-active={i === active}
            type="button"
            role="option"
            tabindex="-1"
            aria-selected={t.name === effectiveTheme()}
            onpointerdown={(e) => e.preventDefault()}
            onpointermove={() => (active = i)}
            onclick={() => choose(i)}
          >
            <span class="check" aria-hidden="true">
              {#if t.name === effectiveTheme()}
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
                  <path d="m3.5 8.5 3 3 6-7" />
                </svg>
              {/if}
            </span>
            <span class="row-label">{t.label}</span>
            {#if t.name === themeChoice.defaultTheme}<span class="row-hint">default</span>{/if}
          </button>
        {:else}
          <div class="pop-none">No themes</div>
        {/each}
        <div class="pop-divider label" role="presentation">Colour scheme</div>
        <div class="segments" role="presentation">
          {#each SCHEMES as s, j (s)}
            <button
              id="theme-opt-{lead + themeCount + j}"
              class="seg"
              class:is-active={lead + themeCount + j === active}
              class:is-selected={s === effectiveScheme()}
              type="button"
              role="option"
              tabindex="-1"
              aria-selected={s === effectiveScheme()}
              onpointerdown={(e) => e.preventDefault()}
              onpointermove={() => (active = lead + themeCount + j)}
              onclick={() => choose(lead + themeCount + j)}
            >
              {schemeLabel[s]}
            </button>
          {/each}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
    flex: none;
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
  .icon-btn:hover,
  .icon-btn.is-open {
    color: var(--chrome-text);
  }
  .icon-btn svg {
    width: 16px;
    height: 16px;
  }
  .pop {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 40;
    width: 240px;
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
  .pop-list {
    max-height: min(420px, 70vh);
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
  .pop-divider {
    margin: 6px 8px 6px;
    padding-top: 8px;
    border-top: 1px solid var(--border);
    color: var(--text-subtle);
    font-size: 11px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 30px;
    padding: 4px 8px 4px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text);
    font-size: 13px;
    text-align: left;
    cursor: var(--pointer);
  }
  .row.is-active {
    background: var(--surface-selected);
  }
  .check {
    display: inline-flex;
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--accent);
  }
  .check svg {
    width: 14px;
    height: 14px;
  }
  .row-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row-hint {
    margin-left: auto;
    color: var(--text-subtle);
    font-size: 12px;
  }
  .segments {
    display: flex;
    gap: 2px;
    padding: 2px;
    margin: 0 4px 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
  }
  .seg {
    flex: 1;
    height: 26px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-muted);
    font-size: 12.5px;
    cursor: var(--pointer);
  }
  .seg.is-selected {
    background: var(--surface-raised);
    color: var(--text);
    box-shadow: var(--shadow-raised);
  }
  .seg.is-active {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }
  .pop-none {
    padding: 10px 8px;
    color: var(--text-subtle);
    font-size: 13px;
  }
</style>
