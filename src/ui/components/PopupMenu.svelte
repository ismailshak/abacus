<!--
  The app's pop-up menu (lib/popup-menu.svelte.ts): right-click menus drawn in the theme, with key
  caps on the rows, rather than as a native menu. It behaves like a macOS menu. It opens at the
  pointer, flipping away from the window's edges, with nothing highlighted until the pointer or an
  arrow key picks a row. Submenus open beside their row after a short rest, and stay a moment while
  the pointer crosses other rows on its way to them. The keys are the arrows, Home/End, Enter/Space,
  Esc and type-ahead. A press outside, Tab, a wheel, a resize or leaving the window closes it. A
  chosen row blinks, then the menu closes and the item runs.

  Like the other menus, focus moves into the open menu (aria-activedescendant names the highlighted
  row) and its keys stop there, so none reach the board's keymap; it goes back to where it was on
  close. A manual popover, so it sits in the top layer; when the click was inside an open modal
  <dialog> the popover moves into that dialog first, since a modal makes everything outside it inert.
-->
<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { isContextPress } from "../lib/pointer.ts";
  import { closePopupMenu, popupMenu, type OpenPopupMenu } from "../lib/popup-menu.svelte.ts";
  import {
    FLASH_MS,
    SUBMENU_DELAY_MS,
    SUBMENU_GRACE_MS,
    hasChecks,
    nextIndex,
    placeMenu,
    placeSubmenu,
    selectable,
    typeAhead,
    typeAheadWord,
    type MenuItem,
    type Point,
    type Side,
  } from "../lib/popup-menu.ts";
  import Shortcut from "./Shortcut.svelte";

  interface Level {
    /** New for each panel, so a different submenu at the same depth gets a fresh panel and placement. */
    key: number;
    items: MenuItem[];
    /** The row in the parent level this submenu hangs from; -1 for the root. */
    parent: number;
    /** The highlighted row, or -1. */
    active: number;
    label: string;
  }

  /** Set on the element a menu is for while it is open (styled below). */
  const MARK = "data-menu-target";
  /** A right button released over a row chooses it only this long after the menu opened. */
  const DRAG_PICK_MS = 200;

  let layer = $state<HTMLElement>();
  let levels = $state<Level[]>([]);
  /** The level the keys act on: the deepest one the keys or the pointer went into. */
  let depth = $state(0);
  /** The chosen row while it blinks; input waits meanwhile. */
  let flash = $state<{ level: number; index: number } | null>(null);

  const panels: (HTMLElement | undefined)[] = [];
  const sides: Side[] = [];
  let at: Point = { x: 0, y: 0 };
  let returnTo: HTMLElement | null = null;
  let marked: HTMLElement | null = null;
  /** Where the layer lives when it is not borrowed by a modal dialog. */
  let home: Element | null = null;
  let nextKey = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let hovered = "";
  let openedAt = 0;
  /** The pointer has moved over the menu since it opened, so a right-button release there is a choice. */
  let armed = false;
  let word = "";
  let wordAt = -Infinity;

  const rowId = (level: number, index: number): string => `popup-menu-${level}-${index}`;
  const inMenu = (t: EventTarget | null): boolean => t instanceof Node && !!layer?.contains(t);

  $effect(() => {
    const menu = popupMenu.open;
    const el = layer;
    if (!menu || !el) return;
    untrack(() => start(menu, el));

    const onDown = (e: PointerEvent) => {
      if (inMenu(e.target)) return;
      // A right-click (or Control-click) elsewhere goes on to open that target's menu in the same gesture.
      const secondary = isContextPress(e);
      close(true);
      if (secondary) return;
      // Any other press outside only closes the menu, as on macOS: it does not also click, drag or focus.
      e.preventDefault();
      e.stopPropagation();
      swallowClick();
    };
    // The wheel rather than scroll events: focusing the target can scroll it into view just after opening.
    const onWheel = (e: WheelEvent) => {
      if (!inMenu(e.target)) close(true);
    };
    const onAway = () => close(true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    window.addEventListener("resize", onAway);
    window.addEventListener("blur", onAway);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("resize", onAway);
      window.removeEventListener("blur", onAway);
      teardown();
    };
  });

  function start(menu: OpenPopupMenu, el: HTMLElement): void {
    home ??= el.parentElement;
    const focused = document.activeElement;
    // Opened again over itself: focus still goes back to where it was before the first one.
    if (!inMenu(focused)) returnTo = focused instanceof HTMLElement ? focused : null;
    at = menu.at;
    marked?.removeAttribute(MARK);
    marked = menu.mark ?? null;
    marked?.setAttribute(MARK, "");
    levels = [{ key: ++nextKey, items: menu.items, parent: -1, active: -1, label: menu.label ?? "Menu" }];
    depth = 0;
    flash = null;
    hovered = "";
    armed = false;
    word = "";
    openedAt = performance.now();
    const host = menu.from.closest("dialog:modal") ?? home;
    if (el.matches(":popover-open")) el.hidePopover();
    if (host && el.parentNode !== host) host.append(el);
    // Shown afresh each time, so it goes above anything opened since (another dialog, a toast).
    el.showPopover();
    void tick().then(() => focusLevel(0));
  }

  /** Put everything away. Safe to call twice: close() runs it at once, the effect again on its way out. */
  function teardown(): void {
    clearTimeout(timer);
    clearTimeout(flashTimer);
    marked?.removeAttribute(MARK);
    marked = null;
    const el = layer;
    if (el?.matches(":popover-open")) el.hidePopover();
    if (el && home && el.parentNode !== home) home.append(el);
    levels = [];
    flash = null;
    depth = 0;
  }

  /** Close the menu; `restore` puts focus back where it was when it opened. */
  function close(restore: boolean): void {
    if (!popupMenu.open) return;
    const back = returnTo;
    returnTo = null;
    closePopupMenu();
    teardown();
    if (restore && back?.isConnected && back !== document.body) back.focus({ preventScroll: true });
  }

  /** Eat the click that follows a press which only closed the menu (and its mousedown, which would move focus). */
  function swallowClick(): void {
    const eat = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.type === "click") done();
    };
    const done = () => {
      window.removeEventListener("mousedown", eat, true);
      window.removeEventListener("click", eat, true);
      window.removeEventListener("pointerdown", done, true);
    };
    window.addEventListener("mousedown", eat, true);
    window.addEventListener("click", eat, true);
    // A press dragged off and released elsewhere never clicks: the next press stops the eating.
    window.addEventListener("pointerdown", done, true);
  }

  function focusLevel(level: number): void {
    depth = level;
    const p = panels[level];
    if (p && document.activeElement !== p) p.focus({ preventScroll: true });
  }

  /** Keep the first `n` levels, closing the submenus past them. Focus moves up first if it was in one. */
  function truncate(n: number): void {
    if (levels.length <= n) return;
    if (depth >= n) focusLevel(n - 1);
    levels.splice(n);
  }

  /** Open the submenu on row `index` of `level`. From the keys, its first row is highlighted and focus goes in. */
  function openSub(level: number, index: number, viaKeys: boolean): void {
    clearTimeout(timer);
    const lv = levels[level];
    const item = lv?.items[index];
    if (!lv || item?.kind !== "submenu" || !selectable(item)) return;
    lv.active = index;
    if (levels[level + 1]?.parent !== index) {
      truncate(level + 1);
      levels.push({ key: ++nextKey, items: item.items, parent: index, active: -1, label: item.label });
    }
    if (!viaKeys) return;
    const child = levels[level + 1];
    if (child && child.active < 0) child.active = nextIndex(child.items, -1, 1);
    void tick().then(() => focusLevel(level + 1));
  }

  /** Close the submenu the keys are in and go back to its row. */
  function back(): void {
    if (depth > 0) truncate(depth);
  }

  function choose(level: number, index: number, viaKeys = false): void {
    if (flash) return;
    const lv = levels[level];
    const item = lv?.items[index];
    if (!lv || !item || !selectable(item)) return;
    if (item.kind === "submenu") {
      openSub(level, index, viaKeys);
      return;
    }
    if (item.kind !== "action") return;
    clearTimeout(timer);
    truncate(level + 1);
    lv.active = index;
    const run = item.run;
    const done = () => {
      close(true);
      run();
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      done();
      return;
    }
    flash = { level, index };
    flashTimer = setTimeout(done, FLASH_MS);
  }

  /** The pointer is over row `index` of `level` (a separator included). */
  function hover(level: number, index: number): void {
    if (flash) return;
    armed = true;
    const key = `${level}:${index}`;
    if (hovered === key) return;
    hovered = key;
    const lv = levels[level];
    const item = lv?.items[index];
    if (!lv || !item) return;
    if (depth !== level) focusLevel(level);
    clearTimeout(timer);
    const child = levels[level + 1];
    lv.active = selectable(item) ? index : -1;
    if (child?.parent === index) return;
    const opens = item.kind === "submenu" && selectable(item);
    if (child)
      // Another row's submenu is open: leave it a moment, in case the pointer is on its way there.
      timer = setTimeout(() => {
        truncate(level + 1);
        if (opens) openSub(level, index, false);
      }, SUBMENU_GRACE_MS);
    else if (opens) timer = setTimeout(() => openSub(level, index, false), SUBMENU_DELAY_MS);
  }

  /** The pointer reached a submenu: keep it, and its row highlighted. */
  function enterPanel(level: number): void {
    const lv = levels[level];
    const parent = levels[level - 1];
    if (flash || !lv || !parent) return;
    clearTimeout(timer);
    parent.active = lv.parent;
  }

  /** The pointer left a panel: nothing there stays highlighted but the row of an open submenu. */
  function leavePanel(level: number): void {
    const lv = levels[level];
    if (flash || !lv) return;
    clearTimeout(timer);
    hovered = "";
    lv.active = levels[level + 1]?.parent ?? -1;
  }

  /** Press, drag, release: a right button let go over a row chooses it, as on macOS. */
  function onpointerup(e: PointerEvent, level: number, index: number): void {
    if (e.button === 2 && armed && performance.now() - openedAt > DRAG_PICK_MS) choose(level, index);
  }

  /** Keep the highlighted row in view when the keys move it in a menu taller than the window. */
  function reveal(): void {
    const level = depth;
    void tick().then(() => panels[level]?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" }));
  }

  function highlight(lv: Level, index: number): void {
    truncate(depth + 1);
    lv.active = index;
    reveal();
  }

  function onkeydown(e: KeyboardEvent): void {
    // Keys inside the menu never reach the board's keymap.
    e.stopPropagation();
    if (e.isComposing) return;
    if (flash) {
      e.preventDefault();
      return;
    }
    const lv = levels[depth];
    if (!lv || e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
        e.preventDefault();
        highlight(lv, nextIndex(lv.items, lv.active, e.key === "ArrowDown" ? 1 : -1));
        return;
      case "Home":
      case "End":
        e.preventDefault();
        highlight(lv, nextIndex(lv.items, -1, e.key === "Home" ? 1 : -1));
        return;
      case "ArrowRight":
        e.preventDefault();
        if (lv.items[lv.active]?.kind === "submenu") openSub(depth, lv.active, true);
        return;
      case "ArrowLeft":
        e.preventDefault();
        back();
        return;
      case "Enter":
      case " ":
        e.preventDefault();
        if (lv.active >= 0) choose(depth, lv.active, true);
        return;
      case "Escape":
        // Prevented, so an open <dialog> around the menu does not take it as its own cancel.
        e.preventDefault();
        if (depth > 0) back();
        else close(true);
        return;
      case "Tab":
        e.preventDefault();
        close(true);
        return;
    }
    if (e.key.length !== 1) return;
    e.preventDefault();
    const now = performance.now();
    word = typeAheadWord(word, wordAt, e.key, now);
    wordAt = now;
    const i = typeAhead(lv.items, word, lv.active);
    if (i >= 0) highlight(lv, i);
  }

  function onfocusout(e: FocusEvent): void {
    // Focus went somewhere else on purpose (not between our panels, not to nowhere as a panel closed).
    if (e.relatedTarget instanceof Node && !inMenu(e.relatedTarget)) close(false);
  }

  /** Registers a level's panel and places it once it has a size: at the pointer, or beside its row. */
  function panel(level: number): Attachment<HTMLElement> {
    return (el) => {
      panels[level] = el;
      untrack(() => place(el, level));
      return () => {
        if (panels[level] === el) panels[level] = undefined;
      };
    };
  }

  function place(el: HTMLElement, level: number): void {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const parentEl = panels[level - 1];
    const row = parentEl?.querySelector(`[data-index="${levels[level]?.parent ?? -1}"]`);
    let pos: Point;
    if (level === 0 || !parentEl || !row) {
      pos = placeMenu(at, size, viewport);
      sides[level] = "right";
    } else {
      const p = parentEl.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      // Line the submenu's first row up with the row it hangs from.
      const first = el.querySelector("[data-index]");
      const inset = first ? first.getBoundingClientRect().top - el.getBoundingClientRect().top : 0;
      const box = { left: p.left, right: p.right, top: r.top, bottom: r.bottom };
      const placed = placeSubmenu(box, size, viewport, inset, sides[level - 1] ?? "right");
      sides[level] = placed.side;
      pos = placed;
    }
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="layer"
  popover="manual"
  bind:this={layer}
  style:--flash-ms="{FLASH_MS}ms"
  {onkeydown}
  {onfocusout}
  oncontextmenu={(e) => e.preventDefault()}
>
  {#each levels as lv, L (lv.key)}
    {@const checks = hasChecks(lv.items)}
    <div
      class="panel"
      class:has-checks={checks}
      role="menu"
      tabindex="-1"
      aria-label={lv.label}
      aria-activedescendant={lv.active >= 0 ? rowId(L, lv.active) : undefined}
      onpointerenter={() => enterPanel(L)}
      onpointerleave={() => leavePanel(L)}
      {@attach panel(L)}
    >
      {#each lv.items as item, i (i)}
        {#if item.kind === "separator"}
          <div class="sep" role="separator" onpointermove={() => hover(L, i)}></div>
        {:else}
          {@const check = item.kind === "action" ? item.checked : undefined}
          {@const sub = item.kind === "submenu"}
          {@const open = sub && levels[L + 1]?.parent === i}
          <div
            id={rowId(L, i)}
            class="row"
            class:is-active={lv.active === i || open}
            class:is-flash={flash?.level === L && flash.index === i}
            class:is-disabled={item.disabled}
            data-index={i}
            role={check === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={check}
            aria-disabled={item.disabled || undefined}
            aria-haspopup={sub ? "menu" : undefined}
            aria-expanded={sub ? open : undefined}
            tabindex="-1"
            onpointermove={() => hover(L, i)}
            onpointerdown={(e) => e.preventDefault()}
            onpointerup={(e) => onpointerup(e, L, i)}
            onclick={() => choose(L, i)}
            onkeydown={() => {}}
          >
            {#if checks}
              <span class="check" aria-hidden="true">
                {#if check}
                  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
                    <path d="m3.5 8.5 3 3 6-7" />
                  </svg>
                {/if}
              </span>
            {/if}
            <span class="text">{item.label}</span>
            {#if item.kind === "submenu"}
              <svg
                class="chevron"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                aria-hidden="true"
              >
                <path d="m6 3.5 4.5 4.5L6 12.5" />
              </svg>
            {:else if item.keys}
              <span class="keys" aria-hidden="true"><Shortcut keys={item.keys} /></span>
            {/if}
          </div>
        {/if}
      {/each}
    </div>
  {/each}
</div>

<style>
  /* The popover itself is a window-sized, click-through layer; only its panels take the pointer. */
  .layer {
    position: fixed;
    inset: 0;
    width: auto;
    height: auto;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    overflow: visible;
    pointer-events: none;
  }
  .panel {
    position: absolute;
    top: 0;
    left: 0;
    min-width: 190px;
    max-width: 320px;
    max-height: calc(100vh - 12px);
    overflow-y: auto;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
    font-family: var(--font-ui);
    font-size: 13px;
    line-height: 1.4;
    pointer-events: auto;
    user-select: none;
    -webkit-user-select: none;
    scrollbar-width: var(--scrollbar-width);
    scrollbar-color: var(--scrollbar-color);
    animation: menu-in var(--dur-fast) var(--ease-out);
  }
  .panel:focus {
    outline: none;
  }
  @keyframes menu-in {
    from {
      opacity: 0;
    }
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
    padding: 3px 8px;
    border-radius: var(--radius-control);
    white-space: nowrap;
    cursor: var(--pointer);
  }
  .has-checks .row {
    padding-left: 6px;
  }
  .row.is-active {
    background: var(--surface-selected);
  }
  /* macOS's blink of the chosen row before the menu closes. */
  .row.is-flash {
    animation: menu-flash var(--flash-ms) linear;
  }
  @keyframes menu-flash {
    50% {
      background: transparent;
    }
  }
  .row.is-disabled {
    color: var(--text-subtle);
    cursor: default;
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
  .text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .keys {
    display: inline-flex;
    flex: none;
    gap: 3px;
    margin-left: 16px;
  }
  .chevron {
    flex: none;
    width: 12px;
    height: 12px;
    margin-left: 16px;
    color: var(--text-subtle);
  }
  .row.is-active .chevron {
    color: var(--text-muted);
  }
  .sep {
    height: 1px;
    margin: 4px 6px;
    background: var(--border);
  }
  @media (prefers-reduced-motion: reduce) {
    .panel,
    .row.is-flash {
      animation: none;
    }
  }
  /* The item a menu is for, ringed while the menu is open (focus has moved into the menu). */
  :global([data-menu-target]) {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }
</style>
