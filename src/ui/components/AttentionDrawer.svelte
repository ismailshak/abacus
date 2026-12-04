<!--
  The Big Picture's needs-attention drawer, along the bottom. Closed, it is one summary line of counts;
  open, four columns (Overdue, Due soon, Waiting on, Stale) under it, each scrolling on its own.

  Rows come from the selectors in lib/attention.ts; this component only draws and navigates them.
  Focus is roving, like the board: `focus` is the logical position (lib/attention-nav.ts) and DOM focus
  follows it while the drawer is the active pane (bigPicture.pane, lib/view.svelte.ts).
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import type { WaitingResponse } from "../../shared/types.ts";
  import { attentionColumns, waitingKey } from "../lib/attention.ts";
  import { firstFocus, moveAcross, moveInColumn, refocus, type DrawerFocus } from "../lib/attention-nav.ts";
  import { getApp } from "../lib/context.ts";
  import { linkToCopy } from "../lib/bead-commands.ts";
  import { registerContextTarget } from "../lib/context-menu.ts";
  import { copyWithToast, pageBase } from "../lib/copy.ts";
  import { currentScope, registerCommands } from "../lib/keyboard.ts";
  import { graphHook } from "../lib/open-graph.ts";
  import { saveSettings } from "../lib/settings.ts";
  import { showToast } from "../lib/toasts.svelte.ts";
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import { bigPicture, drawerFocus, treeFocus } from "../lib/view.svelte.ts";
  import { waitingPrefixIn } from "../../shared/waiting.ts";
  import AttentionRow from "./AttentionRow.svelte";

  const { store, config, applyConfig } = getApp();

  let now = $state(Date.now());
  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  // When each waiting label was added. Only fetched while some open bead carries one; until it arrives (or if
  // it fails) the column counts from updated_at.
  const wkey = $derived(waitingKey(store.beads.values(), waitingPrefixIn(config.attention)));
  let waitingSince = $state.raw<ReadonlyMap<string, Readonly<Record<string, string>>>>(new Map());
  $effect(() => {
    if (wkey === "") {
      waitingSince = new Map();
      return;
    }
    let stale = false;
    void fetch("/api/waiting")
      .then((r) => (r.ok ? (r.json() as Promise<WaitingResponse>) : null))
      .then((body) => {
        if (!stale && body) waitingSince = new Map(Object.entries(body.since));
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  });

  const columns = $derived(
    attentionColumns({
      beads: store.beads.values(),
      byId: store.index.byId,
      now,
      me: config.me,
      settings: config.attention,
      waitingSince,
    }),
  );
  // Focus names rows by key: the same bead can sit twice in Waiting on (once per person).
  const cols = $derived(columns.map((c) => c.rows.map((r) => r.key)));
  /** The bead a focus stands for. */
  const beadOf = (f: DrawerFocus): string => columns[f.col]?.rows.find((r) => r.key === f.id)?.id ?? f.id;

  let focus = $state<DrawerFocus | null>(null);
  // Keep focus on a row that exists when the lists change.
  $effect(() => {
    const next = refocus(
      cols,
      untrack(() => focus),
    );
    untrack(() => (focus = next));
  });

  const open = $derived(bigPicture.drawerOpen);
  const active = $derived(open && bigPicture.pane === "drawer");

  let rootEl = $state<HTMLElement>();

  function rowEl(f: DrawerFocus): HTMLElement | null {
    return rootEl?.querySelector<HTMLElement>(`[data-col="${f.col}"] [data-key="${CSS.escape(f.id)}"]`) ?? null;
  }

  /**
   * Put DOM focus on the focused row, or on the drawer itself when every column is empty (never the
   * bar: it is a mouse handle, and the keyboard reaches the drawer through a and w). Unless `force`, only
   * when focus is already in the drawer or nowhere, so a refresh never pulls it out of a menu.
   */
  function syncDomFocus(force = false): void {
    if (!rootEl || !active || ui.openId !== null || ui.helpOpen) return;
    const current = document.activeElement;
    if (!force && current !== document.body && current !== null && !rootEl.contains(current)) return;
    const row = focus && rowEl(focus);
    const el = row ?? rootEl;
    if (current !== el) el.focus({ preventScroll: true });
    if (row) row.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  $effect(() => {
    void [focus, active, ui.openId, ui.helpOpen];
    void tick().then(() => syncDomFocus());
  });

  /** Make the drawer the active pane, opening it if needed, and focus it. */
  function enterDrawer(): void {
    bigPicture.drawerOpen = true;
    bigPicture.pane = "drawer";
    focus ??= firstFocus(cols);
    void tick().then(() => syncDomFocus(true));
  }

  /** Hand focus back to the tree and leave the drawer open. */
  function toTree(): void {
    bigPicture.pane = "tree";
    treeFocus.to();
  }

  /** Close the drawer and hand focus back to the tree. */
  function closeDrawer(): void {
    bigPicture.drawerOpen = false;
    bigPicture.pane = "tree";
    treeFocus.to();
  }

  function move(next: DrawerFocus | null): void {
    if (next === null) return;
    focus = next;
    if (ui.openId !== null) ui.openId = beadOf(next); // the bead modal follows j/k
    void tick().then(() => syncDomFocus(true));
  }

  function openRow(f: DrawerFocus): void {
    focus = f;
    bigPicture.pane = "drawer";
    // Not openBead(): that moves the board's focus, which should stay where it was.
    ui.openId = beadOf(f);
  }

  onMount(() => {
    // Entering the view with something overdue or due soon starts in the drawer (view.svelte.ts sets the pane).
    if (active) enterDrawer();
  });

  // A decision made after mount (the beads loaded after a cold load to #big-picture) opens the drawer through this.
  $effect(() => {
    drawerFocus.to = enterDrawer;
    return () => {
      drawerFocus.to = () => {};
    };
  });

  $effect(() =>
    registerCommands({
      "attention.toggle": () => {
        if (active) closeDrawer();
        else enterDrawer();
      },
      "attention.close": () => closeDrawer(),
      "attention.switch": () => {
        if (active) toTree();
        else enterDrawer();
      },
      "attention.down": () => move(focus && moveInColumn(cols, focus, 1)),
      "attention.up": () => move(focus && moveInColumn(cols, focus, -1)),
      "attention.left": () => move(focus && moveAcross(cols, focus, -1)),
      "attention.right": () => move(focus && moveAcross(cols, focus, 1)),
      "attention.open": () => {
        if (!focus) return false;
        openRow(focus);
      },
      "attention.graph": () => {
        if (!focus) return false;
        graphHook.aroundBead(beadOf(focus));
      },
    }),
  );

  // y y and y x copy the focused row's bead, as on the board; only while keys go to the drawer, so the
  // board's and the bead modal's copies keep theirs.
  $effect(() =>
    registerCommands(
      {
        "card.copyId": () => {
          const b = focus ? store.beads.get(beadOf(focus)) : undefined;
          if (!b) return false;
          void copyWithToast(b.id, b.id);
        },
        "card.copyLink": () => {
          const b = focus ? store.beads.get(beadOf(focus)) : undefined;
          if (!b) return false;
          void copyWithToast(linkToCopy(b, config.links, pageBase()).url, `link to ${b.id}`);
        },
      },
      { when: () => currentScope() === "attention" },
    ),
  );

  // Right-click on a row (lib/context-menu.ts): focus it like a click would, without opening it.
  $effect(() =>
    registerContextTarget("attention", (el) => {
      const f = focusOf(el);
      if (!f || !open) return null;
      const at = (): DrawerFocus | null => {
        const row = cols[f.col]?.indexOf(f.id) ?? -1;
        return row >= 0 ? { col: f.col, row, id: f.id } : null;
      };
      return {
        id: beadOf(f),
        target: { kind: "attention" },
        focus: () => {
          const cur = at();
          if (!cur || !bigPicture.drawerOpen || !store.beads.has(beadOf(cur))) return false;
          focus = cur;
          bigPicture.pane = "drawer";
          void tick().then(() => syncDomFocus(true));
          return true;
        },
      };
    }),
  );

  // With the bead modal open from a drawer row, j k h l walk the drawer like they walk the board. The
  // tree registers the same commands; the active pane decides which one gets them.
  $effect(() =>
    registerCommands(
      {
        "focus.down": () => modalMove(() => focus && moveInColumn(cols, focus, 1)),
        "focus.up": () => modalMove(() => focus && moveInColumn(cols, focus, -1)),
        "focus.left": () => modalMove(() => focus && moveAcross(cols, focus, -1)),
        "focus.right": () => modalMove(() => focus && moveAcross(cols, focus, 1)),
      },
      { when: () => bigPicture.pane === "drawer" },
    ),
  );

  function modalMove(next: () => DrawerFocus | null): boolean {
    if (!active || ui.openId === null || !focus) return false;
    move(next());
    return true;
  }

  /** The switch exists while a prefix is configured; with none there is no waiting feature to turn on. */
  const canToggleWaiting = $derived(config.attention.waitingPrefix !== "");
  let savingWaiting = $state(false);

  /** Turn the Waiting on column and chips on or off, saved to config.json like a change in Settings. */
  async function toggleWaiting(): Promise<void> {
    if (savingWaiting) return;
    savingWaiting = true;
    try {
      const body = await saveSettings({ attention: { showWaiting: !config.attention.showWaiting } });
      applyConfig(body.config);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), { tone: "error" });
    } finally {
      savingWaiting = false;
    }
  }

  function onBarClick(): void {
    if (open) closeDrawer();
    else enterDrawer();
  }

  /** The drawer focus a row element (or something inside it) stands for. */
  function focusOf(target: EventTarget | null): DrawerFocus | null {
    const el = (target as HTMLElement | null)?.closest<HTMLElement>("[data-col] [data-key]");
    const col = Number(el?.closest<HTMLElement>("[data-col]")?.dataset["col"]);
    const id = el?.dataset["key"];
    if (id === undefined || Number.isNaN(col)) return null;
    const row = cols[col]?.indexOf(id) ?? -1;
    return row >= 0 ? { col, row, id } : null;
  }

  function onfocusin(e: FocusEvent): void {
    if (!open) return;
    bigPicture.pane = "drawer";
    // A closing dialog puts focus back on the row that opened it; j/k in the bead modal may have moved
    // on since, so the logical focus wins there.
    if ((e.relatedTarget as HTMLElement | null)?.closest("dialog")) {
      void tick().then(() => syncDomFocus(true));
      return;
    }
    const f = focusOf(e.target);
    if (f) focus = f;
  }

  // Row clicks are delegated, like the board's card clicks: rows are focus stops, not buttons, and Enter
  // reaches them through the keymap (attention.open).
  let columnsEl = $state<HTMLElement>();
  $effect(() => {
    const el = columnsEl;
    if (!el) return;
    const onClick = (e: MouseEvent): void => {
      const f = focusOf(e.target);
      if (f) openRow(f);
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  });
</script>

<section
  class="attention"
  class:is-open={open}
  bind:this={rootEl}
  tabindex="-1"
  aria-label="Needs attention"
  {onfocusin}
>
  <button
    class="bar"
    type="button"
    tabindex="-1"
    aria-expanded={open}
    aria-controls="attention-columns"
    use:tooltip={{
      text: open ? "Close needs attention" : "Open needs attention",
      placement: "top",
      command: "attention.toggle",
    }}
    onclick={onBarClick}
  >
    <svg class="chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <path d="m4.5 10 3.5-3.5 3.5 3.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <span class="bar-title">Needs attention</span>
    {#each columns as c (c.kind)}
      <span class="sep" aria-hidden="true">·</span>
      <span class="count" data-kind={c.kind} class:is-zero={c.rows.length === 0}>
        <b>{c.rows.length}</b>
        {c.summary}
      </span>
    {/each}
  </button>
  {#if canToggleWaiting}
    <button
      class="waiting-switch"
      type="button"
      tabindex="-1"
      aria-pressed={config.attention.showWaiting}
      disabled={savingWaiting}
      use:tooltip={{
        text: config.attention.showWaiting ? "Hide Waiting on" : "Show Waiting on",
        placement: "top",
      }}
      onclick={toggleWaiting}
    >
      Waiting on
    </button>
  {/if}
  <div
    class="columns"
    id="attention-columns"
    style:grid-template-columns="repeat({columns.length}, minmax(0, 1fr))"
    bind:this={columnsEl}
    inert={!open}
  >
    {#each columns as c, ci (c.kind)}
      <section class="column" data-col={ci} aria-labelledby="attention-{c.kind}">
        <h2 class="column-head">
          <span class="label" id="attention-{c.kind}">{c.label}</span>
          <span class="column-count">{c.rows.length}</span>
        </h2>
        {#if c.rows.length === 0}
          <p class="empty">{c.empty}</p>
        {:else}
          <div class="rows">
            {#each c.rows as row (row.key)}
              <AttentionRow {row} active={focus !== null && focus.col === ci && focus.id === row.key} />
            {/each}
          </div>
        {/if}
      </section>
    {/each}
  </div>
</section>

<style>
  .attention {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border);
    background: var(--surface-side);
  }

  /* ── Summary bar: content tokens, not chrome, since it belongs to the drawer below it ── */
  /* Floats over the right end of the bar, which is a button of its own and can't hold another. */
  .waiting-switch {
    position: absolute;
    top: 6px;
    right: 20px;
    padding: 2px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: transparent;
    color: var(--text-subtle);
    font-size: 12px;
    cursor: var(--pointer);
  }
  .waiting-switch[aria-pressed="true"] {
    border-color: var(--text-subtle);
    color: var(--text);
  }
  .waiting-switch:hover {
    color: var(--text);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 20px;
    border: 0;
    background: var(--surface-raised);
    color: var(--text-muted);
    font-size: 12.5px;
    text-align: left;
    white-space: nowrap;
    cursor: var(--pointer);
    transition: color var(--dur-fast) var(--ease-out);
  }
  .bar:hover {
    color: var(--text);
  }
  .attention:focus,
  .bar:focus {
    outline: none;
  }
  .chevron {
    flex: none;
    width: 14px;
    height: 14px;
    transition: transform var(--dur-med) var(--ease-out);
  }
  .is-open .chevron {
    transform: rotate(180deg);
  }
  .bar-title {
    color: var(--text);
    font-weight: var(--strong-weight);
  }
  .sep {
    color: var(--text-subtle);
    opacity: 0.6;
  }
  .count b {
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: var(--strong-weight);
    font-variant-numeric: tabular-nums;
  }
  .count[data-kind="overdue"]:not(.is-zero),
  .count[data-kind="overdue"]:not(.is-zero) b {
    color: var(--danger-text);
  }
  .count.is-zero {
    opacity: 0.55;
  }
  .count.is-zero b {
    color: inherit;
    font-weight: normal;
  }

  /* ── Columns ── */
  .columns {
    display: grid;
    height: clamp(180px, 32vh, 440px);
    border-top: 1px solid var(--border);
    overflow: hidden;
    transition:
      height var(--dur-med) var(--ease-out),
      visibility 0s;
  }
  .attention:not(.is-open) .columns {
    height: 0;
    border-top-color: transparent;
    visibility: hidden;
    transition:
      height var(--dur-med) var(--ease-out),
      border-color 0s linear var(--dur-med),
      visibility 0s linear var(--dur-med);
  }
  .column {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  .column + .column {
    border-left: 1px solid var(--border);
  }
  .column-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin: 0;
    padding: 12px 16px 6px;
    color: var(--text);
    font-size: inherit;
  }
  .column-count {
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: normal;
  }
  .rows {
    flex: 1;
    min-height: 0;
    padding: 0 6px 8px;
    overflow-y: auto;
    scrollbar-width: var(--scrollbar-width);
    scrollbar-color: var(--scrollbar-color);
  }
  .empty {
    margin: 0;
    padding: 2px 16px;
    color: var(--text-subtle);
    font-size: 12.5px;
  }
</style>
