<!--
  One filter control in the filter row: a trigger button, a × that clears just this filter
  while it is active, and a popover listing the options with counts. The popover is a
  listbox: focus stays on its type-to-filter input (or on the list itself), arrow keys move
  the active row, Enter (and Space outside the input) toggles it. In a multi-select, ⌥ (click or
  Enter) excludes a value, and ⌘ (click or Enter) or the row's "only" link keeps just that value.
  Esc, Tab away or a click outside closes it.
-->
<script module lang="ts">
  import type { PickState } from "../lib/filter.ts";

  export interface MenuOption {
    key: string;
    label: string;
    /** Secondary text after the label (also matched by type-to-filter). */
    hint?: string;
    count: number;
    state: PickState;
    /** Rows are grouped; a divider with this text goes before the first row of each named group after the first. */
    group?: string;
    /** Render the label as an epic tag with this style (from epicStyle). */
    tagStyle?: string;
    /** Show this priority's colour dot. */
    dot?: number;
    /** Show this issue type's icon. */
    typeIcon?: string;
  }

  /** One picked value on the trigger, with its menu row's dot or icon. */
  export type TriggerItem = Pick<MenuOption, "key" | "label" | "dot" | "typeIcon"> & {
    /** Drawn as "−label". */
    excluded?: boolean;
  };

  /** What the trigger shows while the filter is active: "Epic: abacus +2". */
  export interface TriggerValue {
    /** Text before the values ("Epic"), or null to show the values alone. */
    prefix: string | null;
    items: TriggerItem[];
    /** Selected values not drawn, shown as "+N". */
    more: number;
    /**
     * Colour the whole control instead of the accent: a style setting --tone-bg, --tone-fg and
     * --tone-line (for an epic, its tag colours; for one priority, a tint of it).
     */
    tone?: string;
  }
</script>

<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { tick } from "svelte";
  import { pickFromModifiers, type PickHow } from "../lib/filter.ts";
  import { boardFocus, filterUi, type FilterMenuName } from "../lib/filters.svelte.ts";
  import Shortcut from "./Shortcut.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  interface Props {
    name: FilterMenuName;
    title: string;
    /** Trigger content while the filter is active, else null. */
    value: TriggerValue | null;
    /** Only read while open. */
    options: () => MenuOption[];
    multi: boolean;
    searchable: boolean;
    /** A single-select only ever gets "toggle". */
    onPick: (key: string, how: PickHow) => void;
    onClear: () => void;
  }

  const { name, title, value, options, multi, searchable, onPick, onClear }: Props = $props();

  const open = $derived(filterUi.open === name);
  let wrapEl = $state<HTMLElement>();
  let triggerEl = $state<HTMLButtonElement>();
  let inputEl = $state<HTMLInputElement>();
  let listEl = $state<HTMLElement>();
  let q = $state("");
  let active = $state(0);
  /** Where focus was when the popover opened, to put it back on close. */
  let returnTo: HTMLElement | null = null;

  const all = $derived(open ? options() : []);
  const shown = $derived.by(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(needle));
  });
  const idBase = $derived(`filter-${name}`);
  /** Rows included or excluded, across all options (not just the shown ones). */
  const picked = $derived(all.filter((o) => o.state !== "off").length);
  /** "only" would change something: some other row is picked. */
  const othersPicked = (o: MenuOption) => picked - (o.state === "off" ? 0 : 1) > 0;

  $effect(() => {
    if (!open) return;
    returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    q = "";
    void tick().then(() => {
      const sel = shown.findIndex((o) => o.state !== "off");
      active = sel >= 0 ? sel : 0;
      (searchable ? inputEl : listEl)?.focus();
      scrollActive();
    });
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrapEl?.contains(e.target)) filterUi.open = null;
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  });

  function close(restore: boolean): void {
    filterUi.open = null;
    if (!restore) return;
    const back = returnTo;
    returnTo = null;
    if (back && back.isConnected && back !== document.body) back.focus();
    else if (back?.dataset["id"]) boardFocus.to("current");
    else triggerEl?.focus();
  }

  function scrollActive(): void {
    listEl?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function choose(i: number, how: PickHow): void {
    const o = shown[i];
    if (!o) return;
    active = i;
    onPick(o.key, multi ? how : "toggle");
    if (!multi) close(true);
  }

  /** The same modifiers as a click: ⌘ only, ⌥ exclude, else toggle. */
  const keyPick = (e: KeyboardEvent): PickHow => pickFromModifiers(e, "toggle");

  function move(to: number): void {
    if (shown.length === 0) return;
    active = Math.max(0, Math.min(shown.length - 1, to));
    void tick().then(scrollActive);
  }

  function onkeydown(e: KeyboardEvent): void {
    // Keys inside the popover never reach the board's keymap.
    e.stopPropagation();
    if (e.isComposing) return;
    const inInput = e.target === inputEl;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(active + 1);
        return;
      case "ArrowUp":
        e.preventDefault();
        move(active - 1);
        return;
      case "Home":
      case "End":
        if (inInput) return;
        e.preventDefault();
        move(e.key === "Home" ? 0 : shown.length - 1);
        return;
      case "Enter":
        e.preventDefault();
        choose(active, keyPick(e));
        return;
      case " ":
        if (inInput) return;
        e.preventDefault();
        choose(active, keyPick(e));
        return;
      case "Escape":
        e.preventDefault();
        close(true);
        return;
    }
  }

  function onfocusout(e: FocusEvent): void {
    if (e.relatedTarget instanceof Node && !wrapEl?.contains(e.relatedTarget)) filterUi.open = null;
  }

  function oninput(): void {
    active = 0;
  }
</script>

<div class="menu" bind:this={wrapEl}>
  <div
    class="ctl"
    class:is-active={value !== null}
    class:is-toned={!!value?.tone}
    class:is-open={open}
    style={value?.tone}
  >
    <button
      bind:this={triggerEl}
      class="ctl-main"
      type="button"
      aria-haspopup="listbox"
      aria-expanded={open}
      onclick={() => (filterUi.open = open ? null : name)}
    >
      {#if value}
        <span class="ctl-value">
          {#if value.prefix}<span class="ctl-prefix">{value.prefix}:</span>{/if}
          {#each value.items as it, i (it.key)}
            {@const plain = it.dot === undefined && it.typeIcon === undefined}
            <span class="ctl-item" class:is-excluded={it.excluded}>
              {#if it.excluded}<span class="ctl-not" aria-hidden="true">−</span><span class="sr-only">not</span>{/if}
              {#if it.dot !== undefined}<i class="dot" data-p={it.dot} aria-hidden="true"></i>{/if}
              {#if it.typeIcon !== undefined}<span class="type" aria-hidden="true"><TypeIcon type={it.typeIcon} /></span
                >{/if}
              <span class="ctl-text">{it.label}{plain && i < value.items.length - 1 ? "," : ""}</span>
            </span>
          {/each}
          {#if value.more > 0}<span class="ctl-more">+{value.more}</span>{/if}
        </span>
      {:else}
        <span class="ctl-text">{title}</span>
      {/if}
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
      </svg>
    </button>
    {#if value !== null}
      <button
        class="ctl-clear"
        type="button"
        use:tooltip={{ text: `Clear ${title.toLowerCase()} filter`, placement: "bottom" }}
        onclick={onClear}
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <path d="m4.5 4.5 7 7m0-7-7 7" />
        </svg>
        <span class="sr-only">Clear {title.toLowerCase()} filter</span>
      </button>
    {/if}
  </div>
  {#if open}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="pop" {onkeydown} {onfocusout}>
      {#if searchable}
        <input
          bind:this={inputEl}
          bind:value={q}
          {oninput}
          class="pop-filter"
          type="text"
          placeholder="Type to filter"
          aria-label="Filter {title.toLowerCase()} options"
          aria-controls="{idBase}-list"
          aria-activedescendant={shown[active] ? `${idBase}-${active}` : undefined}
          autocomplete="off"
          spellcheck="false"
        />
      {/if}
      <div
        bind:this={listEl}
        id="{idBase}-list"
        class="pop-list"
        role="listbox"
        tabindex={searchable ? -1 : 0}
        aria-label={title}
        aria-multiselectable={multi}
        aria-activedescendant={!searchable && shown[active] ? `${idBase}-${active}` : undefined}
      >
        {#each shown as o, i (o.key)}
          {#if o.group && i > 0 && shown[i - 1]?.group !== o.group}
            <div class="pop-divider label" role="presentation">{o.group}</div>
          {/if}
          <button
            id="{idBase}-{i}"
            class="row"
            class:is-active={i === active}
            class:is-empty={o.count === 0 && o.state === "off"}
            class:is-excluded={o.state === "exclude"}
            type="button"
            role="option"
            tabindex="-1"
            aria-selected={o.state === "include"}
            data-row={i}
            onpointerdown={(e) => e.preventDefault()}
            onpointermove={() => (active = i)}
            onclick={(e) => choose(i, pickFromModifiers(e, "toggle"))}
          >
            <span class="check" aria-hidden="true">
              {#if o.state === "include"}
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
                  <path d="m3.5 8.5 3 3 6-7" />
                </svg>
              {:else if o.state === "exclude"}
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
                  <path d="M4 8h8" />
                </svg>
              {/if}
            </span>
            {#if o.state === "exclude"}<span class="sr-only">Not</span>{/if}
            {#if o.dot !== undefined}<i class="dot" data-p={o.dot}></i>{/if}
            {#if o.typeIcon !== undefined}<span class="type"><TypeIcon type={o.typeIcon} /></span>{/if}
            {#if o.tagStyle}
              <span class="tag" style={o.tagStyle}>{o.label}</span>
            {:else}
              <span class="row-label">{o.label}</span>
            {/if}
            {#if o.hint}<span class="row-hint">{o.hint}</span>{/if}
            {#if multi && i === active && othersPicked(o)}
              <!-- Mouse affordance only: ⌘Enter does the same from the keyboard, and a button can't nest in the row. -->
              <span
                class="row-only"
                aria-hidden="true"
                onclick={(e) => {
                  e.stopPropagation();
                  choose(i, "only");
                }}>only</span
              >
            {/if}
            <span class="row-count">{o.count}</span>
          </button>
        {:else}
          <div class="pop-none">No options</div>
        {/each}
      </div>
      {#if multi}
        <div class="pop-hint" aria-hidden="true">
          <Shortcut keys={["⌥"]} /> exclude · <Shortcut keys={["⌘"]} /> only
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .menu {
    position: relative;
    flex: none;
  }
  .ctl {
    display: inline-flex;
    align-items: center;
    height: 26px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
    color: var(--chrome-muted);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .ctl:hover,
  .ctl.is-open {
    color: var(--chrome-text);
    border-color: var(--border-strong);
  }
  .ctl.is-active {
    background: var(--accent-subtle);
    border-color: var(--accent-line);
    color: var(--chrome-text);
  }
  .ctl.is-active.is-toned {
    background: var(--tone-bg);
    border-color: var(--tone-line);
    color: var(--tone-fg);
  }
  .ctl button {
    display: inline-flex;
    align-items: center;
    height: 100%;
    border: 0;
    background: none;
    color: inherit;
    cursor: var(--pointer);
  }
  .ctl-main {
    gap: 4px;
    max-width: 240px;
    padding: 0 6px 0 10px;
    font-size: 12.5px;
  }
  .ctl-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ctl-value {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .ctl-prefix,
  .ctl-more {
    flex: none;
    white-space: nowrap;
  }
  .ctl-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .ctl-item.is-excluded {
    opacity: 0.8;
  }
  .ctl-not {
    margin-right: -3px;
  }
  .ctl svg {
    width: 12px;
    height: 12px;
    flex: none;
  }
  .ctl-clear {
    padding: 0 7px 0 2px;
    opacity: 0.7;
  }
  .ctl-clear:hover {
    opacity: 1;
  }
  .ctl button:focus-visible {
    outline-offset: -2px;
    border-radius: var(--radius-control);
  }
  .pop {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    width: 280px;
    max-height: min(420px, 70vh);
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
  .pop-filter {
    flex: none;
    margin: 8px 8px 4px;
    height: 28px;
    padding: 0 9px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--text);
    font-size: 13px;
    outline: none;
  }
  .pop-filter:focus {
    border-color: var(--focus);
  }
  .pop-filter::placeholder {
    color: var(--text-subtle);
  }
  .pop-list {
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
    margin: 6px 8px 4px;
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
  .row.is-empty,
  .row.is-excluded {
    color: var(--text-subtle);
  }
  .row.is-excluded .check {
    color: var(--text-muted);
  }
  .row.is-excluded .tag {
    opacity: 0.6;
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
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: var(--radius-dot);
    background: var(--p);
  }
  .type {
    display: inline-flex;
    flex: none;
    margin-right: -5px;
  }
  .row-label,
  .tag {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tag {
    height: 19px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    background: var(--epic-bg, var(--surface-sunken));
    color: var(--epic-fg, var(--text-muted));
    font-size: 11.5px;
    font-weight: var(--title-weight);
    line-height: 19px;
  }
  .row.is-empty .tag {
    opacity: 0.6;
  }
  .row-hint {
    min-width: 0;
    overflow: hidden;
    color: var(--text-subtle);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row-only {
    flex: none;
    margin-left: auto;
    padding: 0 6px;
    border-radius: var(--radius-control);
    color: var(--accent);
    font-size: 11.5px;
  }
  .row-only:hover {
    color: var(--accent-hover);
    text-decoration: underline;
  }
  .row-only + .row-count {
    margin-left: 0;
  }
  .row-count {
    flex: none;
    margin-left: auto;
    padding-left: 8px;
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
  }
  .pop-hint {
    flex: none;
    padding: 6px 12px 7px;
    border-top: 1px solid var(--border);
    color: var(--text-subtle);
    font-size: 11px;
  }
  .pop-none {
    padding: 10px 8px;
    color: var(--text-subtle);
    font-size: 13px;
  }
</style>
