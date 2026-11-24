<!--
  The Big Picture's main area: buckets, their epics and sub-epics as a tree, one line per epic, laid
  out as a table: progress by child status, done/total, due date, the next ready bead and the blocked
  count. The data comes from lib/epic-tree.ts; this component renders it and handles keys and clicks.

  - It sits in BigPicture's tree pane, which scrolls on its own above the drawer and sets
    bigPicture.pane = "tree" when anything inside it takes focus. Its keys run in the "tree" scope.
  - Focus is roving, like the board and the drawer: `focusKey` is the logical row, the row with it has
    tabindex 0, and clicks are delegated. treeFocus.to (lib/view.svelte.ts) lets the drawer hand focus
    back to that row.
  - Fold state and the "Closed" toggle are kept per browser (lib/folds.svelte.ts).
  - With the bead modal open from the tree, j/k walk its epic rows (focus.* routed by bigPicture.pane).
-->
<script lang="ts">
  import { tick, untrack } from "svelte";
  import { epicColorKey, shortTitle } from "../lib/bead-info.ts";
  import { laneIndexFor } from "../lib/board.ts";
  import { getApp } from "../lib/context.ts";
  import { dueInfo } from "../lib/dates.ts";
  import { epicStyle } from "../lib/epic.svelte.ts";
  import {
    SEGMENTS,
    SEGMENT_WORDS,
    buildEpicTree,
    firstChild,
    foldTarget,
    foldableKeys,
    moveInTree,
    rollupLines,
    stepEpic,
    visibleRow,
    type Rollup,
    type Segment,
    type TreeMove,
    type TreeRow,
  } from "../lib/epic-tree.ts";
  import { setTreeFolds, setTreeShowClosed, treeClosed, treeFoldState } from "../lib/folds.svelte.ts";
  import { registerContextTarget } from "../lib/context-menu.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { graphHook } from "../lib/open-graph.ts";
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import { onlyPicks } from "../lib/filter.ts";
  import { filters } from "../lib/filters.svelte.ts";
  import { bigPicture, showView, treeFocus } from "../lib/view.svelte.ts";
  import Shortcut from "./Shortcut.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  const { store, config } = getApp();

  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  const showClosed = $derived(treeClosed.shown);
  const view = $derived(buildEpicTree(store.index, config, { now, showClosed, folds: treeFoldState.overrides }));
  /** The visible rows cut into bands, one per bucket, so each bucket can be drawn as a card. */
  const bands = $derived.by(() => {
    const out: TreeRow[][] = [];
    for (const row of view.visible) {
      if (row.kind === "bucket" || out.length === 0) out.push([row]);
      else out[out.length - 1]!.push(row);
    }
    return out;
  });
  const epicCount = $derived(view.rows.reduce((n, r) => n + (r.kind === "epic" ? 1 : 0), 0));

  /** Each segment takes the colour of the board lane that holds its status. */
  const SEGMENT_STATUS: Record<Segment, string> = {
    closed: "closed",
    review: "review",
    progress: "in_progress",
    open: "open",
    deferred: "deferred",
  };
  const segColor = $derived(
    Object.fromEntries(
      SEGMENTS.map((s) => {
        const lane = config.board.lanes[laneIndexFor(SEGMENT_STATUS[s], config.board.lanes)];
        return [s, lane ? `var(--lane-${lane.key}, var(--text-subtle))` : "var(--text-subtle)"];
      }),
    ) as Record<Segment, string>,
  );

  // ---- Focus ----

  let focusKey = $state<string | null>(null);
  // Keep focus on a shown row when the data or the folds change: a hidden row hands it to its ancestor.
  $effect(() => {
    const next = visibleRow(
      view,
      untrack(() => focusKey),
    );
    untrack(() => (focusKey = next));
  });

  let rootEl = $state<HTMLElement>();

  function rowEl(key: string): HTMLElement | null {
    return rootEl?.querySelector<HTMLElement>(`[data-id="${CSS.escape(key)}"]`) ?? null;
  }

  /**
   * Put DOM focus on the focused row. Unless `force`, only while the tree is the active pane and focus
   * is already in it or nowhere, so a refresh never pulls focus out of a menu or the drawer.
   */
  function syncDomFocus(force = false): void {
    if (!rootEl || ui.openId !== null || ui.helpOpen) return;
    const current = document.activeElement;
    const idle = current === null || current === document.body;
    if (!force && (bigPicture.pane !== "tree" || !(idle || rootEl.contains(current)))) return;
    const el = (focusKey !== null ? rowEl(focusKey) : null) ?? rootEl;
    if (current !== el) el.focus({ preventScroll: true });
    if (el !== rootEl) el.scrollIntoView({ block: "nearest" });
  }

  $effect(() => {
    void [focusKey, bigPicture.pane, ui.openId, ui.helpOpen];
    void tick().then(() => syncDomFocus());
  });

  $effect(() => {
    treeFocus.to = () => {
      focusKey ??= view.visible[0]?.key ?? null;
      void tick().then(() => syncDomFocus(true));
    };
    return () => {
      treeFocus.to = () => {};
    };
  });

  function focusRow(key: string | null): boolean {
    if (key === null) return false;
    focusKey = key;
    void tick().then(() => syncDomFocus(true));
    return true;
  }

  // ---- Actions ----

  const current = (): TreeRow | null => (focusKey === null ? null : (view.byKey.get(focusKey) ?? null));

  /** Open a bead in the modal. Not openBead(): that moves the board's focus, which should stay put. */
  function open(id: string): void {
    ui.openId = id;
  }

  /**
   * Fold or unfold rows. Folding away the focused row first moves focus to the outermost row being
   * folded above it, so DOM focus never sits on a row as it is removed (its tooltip's blur would write
   * state mid-render).
   */
  function setFolds(keys: readonly string[], folded: boolean): void {
    if (folded && focusKey !== null) {
      const folding = new Set(keys);
      let target: string | null = null;
      for (let k = view.byKey.get(focusKey)?.parent ?? null; k !== null; k = view.byKey.get(k)?.parent ?? null) {
        if (folding.has(k)) target = k;
      }
      if (target !== null) {
        const hadFocus = rootEl?.contains(document.activeElement) ?? false;
        focusKey = target;
        if (hadFocus) rowEl(target)?.focus({ preventScroll: true });
      }
    }
    setTreeFolds(keys, folded);
  }

  function fold(row: TreeRow, folded: boolean): void {
    if (!row.foldable || row.folded === folded) return;
    setFolds([row.key], folded);
  }

  function openRow(row: TreeRow): boolean {
    if (row.kind === "epic") open(row.bead.id);
    else if (row.kind === "bucket") fold(row, !row.folded);
    else return false;
    return true;
  }

  const move = (dir: TreeMove) => () => focusRow(moveInTree(view, focusKey, dir));

  $effect(() =>
    registerCommands({
      "tree.down": move("down"),
      "tree.up": move("up"),
      "tree.first": move("first"),
      "tree.last": move("last"),
      "tree.collapse": () => {
        const row = current();
        if (!row) return false;
        if (row.foldable && !row.folded) fold(row, true);
        else return focusRow(row.parent);
      },
      "tree.expand": () => {
        const row = current();
        if (!row) return false;
        if (row.foldable && row.folded) fold(row, false);
        else return focusRow(firstChild(view, row.key));
      },
      "tree.open": () => {
        const row = current();
        return row ? openRow(row) : false;
      },
      "tree.openNext": () => {
        const row = current();
        const next = row && row.kind !== "bucket" ? row.rollup.next : null;
        if (!next) return false;
        open(next.id);
      },
      "tree.graph": () => {
        const row = current();
        if (row?.kind !== "epic") return false;
        graphHook.forEpic(row.bead.id);
      },
      "filter.thisEpic": () => {
        const row = current();
        if (row?.kind !== "epic") return false;
        filters.epics = onlyPicks(row.bead.id);
        showView("board");
      },
      "tree.foldToggle": () => {
        const row = foldTarget(view, focusKey);
        if (!row) return false;
        fold(row, !row.folded);
      },
      "tree.foldOpen": () => {
        const row = foldTarget(view, focusKey);
        if (!row) return false;
        fold(row, false);
      },
      "tree.foldClose": () => {
        const row = foldTarget(view, focusKey);
        if (!row) return false;
        fold(row, true);
      },
      "tree.foldOpenAll": () => setFolds(foldableKeys(view), false),
      "tree.foldCloseAll": () => setFolds(foldableKeys(view), true),
    }),
  );

  // Right-click on a row (lib/context-menu.ts): focus it like a click would, without opening or folding it.
  $effect(() =>
    registerContextTarget("tree", (el) => {
      const key = el.dataset["id"];
      const row = key === undefined ? undefined : view.byKey.get(key);
      if (!row) return null;
      return {
        ...(row.kind === "epic" ? { id: row.bead.id } : {}),
        target: {
          kind: "tree",
          row: row.kind,
          foldable: row.foldable,
          folded: row.folded,
          hasNext: row.kind !== "bucket" && !!row.rollup.next,
        },
        focus: () => {
          if (!view.byKey.has(row.key)) return false;
          bigPicture.pane = "tree";
          return focusRow(row.key);
        },
      };
    }),
  );

  /** With the bead modal open from the tree, j/k walk its epic rows and the modal follows. */
  function modalStep(dir: 1 | -1): boolean {
    if (ui.openId === null) return false;
    const key = stepEpic(view, focusKey, dir);
    const row = key === null ? undefined : view.byKey.get(key);
    if (row?.kind === "epic") {
      focusKey = row.key;
      ui.openId = row.bead.id;
    }
    return true;
  }

  // The drawer registers the same commands; the active pane decides which one gets them.
  $effect(() =>
    registerCommands(
      { "focus.down": () => modalStep(1), "focus.up": () => modalStep(-1) },
      { when: () => bigPicture.pane === "tree" },
    ),
  );

  // Clicks are delegated, like the board's and the drawer's: rows are focus stops, not buttons, and
  // Enter reaches them through the keymap (tree.open). The chevron and the next-ready link are mouse
  // affordances with keys of their own (z a, n), so they are not tab stops.
  function onclick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    const rowNode = target.closest<HTMLElement>("[data-id]");
    const row = rowNode?.dataset["id"] === undefined ? undefined : view.byKey.get(rowNode.dataset["id"]);
    if (!row) return;
    focusRow(row.key);
    const next = target.closest<HTMLElement>("[data-next]")?.dataset["next"];
    if (next !== undefined) open(next);
    else if (target.closest("[data-fold]")) fold(row, !row.folded);
    else openRow(row);
  }

  function onfocusin(e: FocusEvent): void {
    // A closing dialog puts focus back on the row that opened it; j/k in the bead modal may have moved
    // on since, so the logical focus wins there.
    if ((e.relatedTarget as HTMLElement | null)?.closest("dialog")) {
      void tick().then(() => syncDomFocus(true));
      return;
    }
    const key = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-id]")?.dataset["id"];
    if (key !== undefined && view.byKey.has(key)) focusKey = key;
  }

  // ---- Text ----

  function rowTip(row: TreeRow): string | null {
    if (row.kind === "bucket") return null;
    if (row.kind === "loose") {
      const lines = ["Work in this bucket with no epic", ...rollupLines(row.rollup, { openOnly: true })];
      if (row.rollup.next) lines.push(`Next ready: ${row.rollup.next.id} ${row.rollup.next.title} (n)`);
      return lines.join("\n");
    }
    const b = row.bead;
    const lines = [`${b.title} (${b.id})`, ...rollupLines(row.rollup)];
    const due = dueOf(row);
    if (due) lines.push(due.title);
    if (row.rollup.next) lines.push(`Next ready: ${row.rollup.next.id} ${row.rollup.next.title} (n)`);
    return lines.join("\n");
  }

  /** The due line's value for the tooltip grid, where "Due" is already the label: "Dec 17", "Tomorrow", "Overdue by 3 days". */
  function dueValue(title: string): string {
    const v = title.replace(/^Due /, "");
    return v.charAt(0).toUpperCase() + v.slice(1);
  }

  function dueOf(row: TreeRow) {
    return row.kind === "epic" ? dueInfo(row.bead, { now, deferred: false, done: row.bead.status === "closed" }) : null;
  }

  function ariaLabel(row: TreeRow): string {
    if (row.kind === "bucket") return `${row.name}, ${row.epics} ${row.epics === 1 ? "epic" : "epics"}`;
    const r = row.rollup;
    if (row.kind === "loose") return `No epic, ${r.total} open, ${r.blocked} blocked`;
    return `${shortTitle(row.bead.title)}, ${r.done} of ${r.total} done, ${r.blocked} blocked`;
  }

  const barLabel = (r: Rollup): string =>
    SEGMENTS.filter((s) => r.counts[s] > 0)
      .map((s) => `${r.counts[s]} ${SEGMENT_WORDS[s]}`)
      .join(", ") || "No work";
</script>

{#snippet chevron(row: TreeRow)}
  {#if row.foldable}
    <button
      type="button"
      class="fold"
      tabindex="-1"
      data-fold={row.key}
      aria-expanded={!row.folded}
      aria-label={row.folded ? "Unfold" : "Fold"}
      use:tooltip={{ text: row.folded ? "Unfold" : "Fold", command: "tree.foldToggle" }}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
        ><path d="M4 6l4 4 4-4" /></svg
      >
    </button>
  {:else}
    <span class="fold-gap"></span>
  {/if}
{/snippet}

<!--
  A row's tooltip drawn as a label/value grid (rowTip stays its plain-text, accessible form). The counts
  carry dots in the progress bar's colours so they map onto the bar under the pointer.
-->
{#snippet rowTipContent(row: TreeRow)}
  {#if row.kind !== "bucket"}
    {@const r = row.rollup}
    {@const rest = SEGMENTS.filter((s) => s !== "closed" && r.counts[s] > 0)}
    <div class="tip-head">
      {#if row.kind === "epic"}
        <span class="tip-title">{row.bead.title}</span>
        <span class="tip-id">{row.bead.id}</span>
      {:else}
        <span class="tip-title">No epic</span>
        <span class="tip-sub">Work in this bucket with no epic</span>
      {/if}
    </div>
    <div class="tip-rule"></div>
    <dl class="tip-grid">
      {#if r.total === 0}
        <dt>Progress</dt>
        <dd>{row.kind === "loose" ? "No open work" : "No work yet"}</dd>
      {:else}
        {#if row.kind === "epic"}
          <dt>Progress</dt>
          <dd>{r.done} of {r.total} done</dd>
        {/if}
        {#if rest.length > 0}
          <dt>{row.kind === "epic" ? "Remaining" : "Open"}</dt>
          <dd class="tip-counts">
            {#each rest as s (s)}
              <span class="tip-count"
                ><span class="tip-dot" data-seg={s} style:--seg={segColor[s]}></span>{r.counts[s]}
                {SEGMENT_WORDS[s]}</span
              >
            {/each}
          </dd>
        {/if}
      {/if}
      {#if r.ready > 0}
        <dt>Ready</dt>
        <dd>{r.ready}</dd>
      {/if}
      {#if r.blocked > 0}
        <dt>Blocked</dt>
        <dd>{r.blocked}</dd>
      {/if}
      {#if row.kind === "epic"}
        {@const due = dueOf(row)}
        {#if due}
          <dt>Due</dt>
          <dd>{dueValue(due.title)}</dd>
        {/if}
      {/if}
      {#if r.next}
        <dt>Next <Shortcut command="tree.openNext" /></dt>
        <dd><span class="tip-id">{r.next.id}</span> {r.next.title}</dd>
      {/if}
    </dl>
  {/if}
{/snippet}

{#snippet measures(row: TreeRow & { rollup: Rollup })}
  {@const r = row.rollup}
  <span class="bar" role="img" aria-label={barLabel(r)}>
    {#each SEGMENTS as s (s)}
      {#if r.counts[s] > 0}
        <span class="seg" data-seg={s} style:flex-grow={r.counts[s]} style:--seg={segColor[s]}></span>
      {/if}
    {/each}
  </span>
  <span class="num">
    {#if row.kind === "loose"}
      {r.total}<span class="of unit">open</span>
    {:else if r.total === 0}
      <span class="of">–</span>
    {:else}
      {r.done}<span class="of">/{r.total}</span>
    {/if}
  </span>
  <span class="due">
    {#if row.kind === "epic"}
      {@const due = dueOf(row)}
      {#if due}<span data-tone={due.tone}>{due.text}</span>{/if}
    {/if}
  </span>
  <span class="next">
    {#if r.next}
      {@const n = r.next}
      <!-- What n opens: the bead's title, then its id, type, priority and due date. -->
      {#snippet nextTip()}
        {@const due = dueInfo(n, { now, deferred: false, done: false })}
        <div class="tip-eyebrow"><span>Next ready</span><Shortcut command="tree.openNext" /></div>
        <span class="tip-line tip-title">{n.title}</span>
        <div class="tip-meta">
          <span class="tip-id">{n.id}</span>
          <span class="tip-note">{n.issue_type} · P{n.priority}{due ? ` · ${due.title}` : ""}</span>
        </div>
      {/snippet}
      <button
        type="button"
        class="next-link"
        tabindex="-1"
        data-next={r.next.id}
        use:tooltip={{ text: `Open ${r.next.id}: ${r.next.title}`, command: "tree.openNext", content: nextTip }}
        onmousedown={(e) => e.preventDefault()}
      >
        <TypeIcon type={r.next.issue_type} />
        <span class="next-title">{r.next.title}</span>
      </button>
    {/if}
  </span>
  <span class="blocked">
    {#if r.blocked > 0}
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
        <circle cx="8" cy="8" r="5.5" /><path d="M4.2 11.8 11.8 4.2" />
      </svg>
      {r.blocked}
    {/if}
  </span>
{/snippet}

<section class="epic-tree" bind:this={rootEl} tabindex="-1" aria-label="Epic tree">
  {#if !store.loaded}
    <p class="state">{store.syncError ?? "Loading beads…"}</p>
  {:else if view.rows.length === 0 && view.hiddenClosed === 0}
    <div class="state empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
        <rect x="3" y="3.5" width="7" height="4" rx="1" />
        <rect x="9" y="10" width="7" height="4" rx="1" />
        <rect x="9" y="16.5" width="7" height="4" rx="1" />
        <path d="M6.5 7.5v10.5H9M6.5 12H9" stroke-linecap="round" />
      </svg>
      <strong>No open epics</strong>
      <span>Epics and the work under them show up here.</span>
    </div>
  {:else}
    <div class="sheet">
      <header class="head">
        <div class="bar-head">
          <h2 class="label">Epics</h2>
          <span class="count">{epicCount}</span>
          {#if view.hiddenClosed > 0 || showClosed}
            <button
              class="chip"
              type="button"
              aria-pressed={showClosed}
              use:tooltip={{ text: showClosed ? "Hide closed epics" : "Show closed epics", placement: "bottom" }}
              onclick={() => setTreeShowClosed(!showClosed)}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
                <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" /><circle
                  cx="8"
                  cy="8"
                  r="2"
                />
                {#if !showClosed}<path d="M2.5 13.5 13.5 2.5" />{/if}
              </svg>
              Closed
              {#if !showClosed}<b>{view.hiddenClosed}</b>{/if}
            </button>
          {/if}
        </div>
        <div class="cols" aria-hidden="true">
          <span class="label">Epic</span>
          <span class="label">Progress</span>
          <span class="label num">Done</span>
          <span class="label">Due</span>
          <span class="label">Next ready</span>
          <span class="label num">Blocked</span>
        </div>
      </header>

      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div class="rows" role="tree" aria-label="Epics by bucket" tabindex="-1" {onclick} {onfocusin}>
        {#each bands as band (band[0]!.key)}
          <div class="band" role="none">
            {#each band as row (row.key)}
              {#snippet tip()}{@render rowTipContent(row)}{/snippet}
              <div
                class="row"
                data-kind={row.kind}
                data-id={row.key}
                data-ctx="tree"
                class:is-closed={row.kind === "epic" && row.bead.status === "closed"}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.foldable ? !row.folded : undefined}
                aria-selected={row.key === focusKey}
                aria-label={ariaLabel(row)}
                tabindex={row.key === focusKey ? 0 : -1}
                style:--depth={row.depth}
                use:tooltip={{ text: rowTip(row), placement: "top", content: tip }}
              >
                {#if row.kind === "bucket"}
                  <span class="name">
                    {@render chevron(row)}
                    <span class="bucket-name">{row.name}</span>
                    {#if row.epics > 0}
                      <span class="bucket-count">{row.epics} {row.epics === 1 ? "epic" : "epics"}</span>
                    {/if}
                  </span>
                {:else if row.kind === "epic"}
                  <span class="name">
                    {@render chevron(row)}
                    <span class="swatch" style={epicStyle(epicColorKey(row.bead, config.epics.colorFrom))}></span>
                    <span class="title">{shortTitle(row.bead.title)}</span>
                    <span class="id">{row.bead.id}</span>
                  </span>
                  {@render measures(row)}
                {:else}
                  <span class="name">
                    {@render chevron(row)}
                    <span class="swatch is-none"></span>
                    <span class="title loose">No epic</span>
                  </span>
                  {@render measures(row)}
                {/if}
              </div>
            {/each}
          </div>
        {/each}
        {#if view.rows.length === 0}
          <p class="all-closed">Every epic is closed.</p>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .epic-tree {
    position: relative;
    min-height: 100%;
    container-type: inline-size;
  }
  .epic-tree:focus,
  .rows:focus {
    outline: none;
  }

  /* One column template for the header and every row, so the tree reads as a table. */
  .sheet {
    --cols: minmax(0, 1fr) 180px 64px 72px minmax(0, 360px) 64px;
    --indent: 18px;
    max-width: 1560px;
    margin: 0 auto;
    padding: 0 20px 24px;
  }

  .head {
    position: sticky;
    top: 0;
    z-index: 1;
    padding-top: 14px;
    background: var(--surface);
  }
  .bar-head {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 28px;
    padding: 0 10px;
  }
  .bar-head h2 {
    margin: 0;
  }
  .count {
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .chip {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--surface-raised);
    color: var(--text-muted);
    font: inherit;
    font-size: 12px;
    cursor: var(--pointer);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .chip:hover {
    border-color: var(--text-subtle);
    color: var(--text);
  }
  .chip:focus {
    outline: none;
  }
  .chip:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }
  .chip b {
    font-family: var(--font-mono);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  .chip svg {
    width: 13px;
    height: 13px;
  }
  .chip[aria-pressed="false"] {
    border-style: dashed;
    background: none;
  }

  .cols,
  .row:not([data-kind="bucket"]) {
    display: grid;
    grid-template-columns: var(--cols);
    align-items: center;
    column-gap: 16px;
  }
  .cols {
    height: 30px;
    margin-top: 6px;
    padding: 0 10px;
    border-bottom: 1px solid var(--border-strong);
    color: var(--text-subtle);
  }
  .num {
    text-align: right;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 10px;
  }
  /* A bucket is a card: sunken header, hairline between its rows. */
  .band {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .row + .row {
    border-top: 1px solid var(--border);
  }
  .row[data-kind="bucket"] + .row {
    border-top-color: var(--border);
  }
  .row {
    position: relative;
    min-width: 0;
    height: 30px;
    padding: 0 10px;
    color: var(--text);
    font-size: 13px;
    cursor: var(--pointer);
    /* Room for the sticky header when a keyboard move scrolls a row into view. */
    scroll-margin-top: 84px;
    scroll-margin-bottom: 8px;
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .row:hover {
    background: var(--surface-sunken);
  }
  .row:focus {
    outline: none;
  }
  .row:focus-visible {
    background: var(--surface-selected);
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .row[data-kind="bucket"] {
    display: flex;
    align-items: center;
    height: 32px;
    background: var(--surface-sunken);
  }
  .row[data-kind="bucket"]:hover {
    background: var(--surface-raised);
  }
  .bucket-name {
    font-weight: var(--strong-weight);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bucket-count {
    flex: none;
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
  }

  .name {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    padding-left: calc(var(--depth) * var(--indent));
  }
  .fold,
  .fold-gap {
    flex: none;
    width: 18px;
    height: 18px;
    margin-right: -3px;
  }
  .fold {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    cursor: var(--pointer);
  }
  .fold:hover {
    background: var(--surface-sunken);
    color: var(--text);
  }
  .row:hover .fold:hover {
    background: var(--border);
  }
  .fold:focus {
    outline: none;
  }
  .fold svg {
    width: 12px;
    height: 12px;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .fold[aria-expanded="false"] svg {
    transform: rotate(-90deg);
  }

  .swatch {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: var(--radius-dot);
    background: var(--epic-bg, var(--text-subtle));
  }
  .swatch.is-none {
    border: 1px dashed var(--border-strong);
    background: none;
  }
  .title {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title.loose {
    color: var(--text-muted);
    font-style: italic;
  }
  .id {
    flex: none;
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .is-closed .title {
    color: var(--text-muted);
  }
  .is-closed .swatch {
    opacity: 0.5;
  }

  /* Progress: one segment per child status, in the colour of the board lane that holds it. */
  .bar {
    display: flex;
    gap: 1.5px;
    height: 6px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--surface-sunken);
  }
  .seg {
    min-width: 2px;
    background: var(--seg);
  }
  .seg[data-seg="deferred"] {
    background: repeating-linear-gradient(-45deg, var(--seg) 0 1.5px, transparent 1.5px 3.5px);
  }
  /* Tooltip counts: a dot per status, drawn like its bar segment. */
  .tip-counts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem 0.75rem;
  }
  .tip-count {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
  }
  .tip-dot {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 50%;
    background: var(--seg);
  }
  .tip-dot[data-seg="deferred"] {
    background: repeating-linear-gradient(-45deg, var(--seg) 0 1.5px, transparent 1.5px 3px);
    box-shadow: inset 0 0 0 1px var(--seg);
  }
  .row:hover .bar,
  .row:focus-visible .bar {
    background: var(--border);
  }

  .row .num,
  .row .due,
  .row .blocked {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .row .num {
    color: var(--text);
  }
  .of {
    color: var(--text-subtle);
  }
  .unit {
    margin-left: 1ch;
  }
  .due {
    color: var(--text-subtle);
  }
  .due [data-tone="soon"] {
    color: var(--text-muted);
  }
  .due [data-tone="overdue"] {
    color: var(--danger-text);
  }

  .next {
    min-width: 0;
  }
  .next-link {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    height: 22px;
    padding: 0 6px;
    margin-left: -6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-size: 12px;
    cursor: var(--pointer);
  }
  .next-link:hover {
    color: var(--text);
    text-decoration: underline;
    text-decoration-color: var(--text-subtle);
    text-underline-offset: 2px;
  }
  .next-link :global(.type-icon) {
    flex: none;
  }
  .next-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .blocked {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    color: var(--text-muted);
  }
  .blocked svg {
    width: 12px;
    height: 12px;
    color: var(--rel-blocked);
  }

  .all-closed {
    margin: 24px 0 0;
    color: var(--text-subtle);
    text-align: center;
  }

  /* Narrow panes drop the next-ready column, then the due column. */
  @container (max-width: 760px) {
    .sheet {
      --cols: minmax(0, 1fr) 120px 64px 72px 56px;
      padding: 0 8px 16px;
    }
    .next,
    .cols > :nth-child(5) {
      display: none;
    }
  }
  @container (max-width: 520px) {
    .sheet {
      --cols: minmax(0, 1fr) 80px 56px 48px;
    }
    .due,
    .cols > :nth-child(4) {
      display: none;
    }
  }

  .state {
    position: absolute;
    inset: 32% 0 auto;
    margin: 0;
    color: var(--text-subtle);
    text-align: center;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 0 24px;
    color: var(--text-muted);
    font-size: 13px;
  }
  .empty svg {
    width: 28px;
    height: 28px;
    margin-bottom: 6px;
    color: var(--text-subtle);
  }
  .empty strong {
    color: var(--text);
    font-size: 14px;
    font-weight: var(--strong-weight);
  }
</style>
