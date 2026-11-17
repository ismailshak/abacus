<!--
  The kanban board: lanes, keyboard focus, drag and drop, and card motion.
  Moving a card (drag or keyboard) only changes its status, to the lane's `write`.
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import type { Bead } from "../../shared/types.ts";
  import {
    boardOptions,
    buildBoard,
    dropIndex,
    findCard,
    findStop,
    firstStop,
    groupAt,
    groupHead,
    headStop,
    inScope,
    laneIndexFor,
    moveWithinLane,
    neighbourLane,
    refocusAfter,
    type FocusMove,
  } from "../lib/board.ts";
  import { getApp } from "../lib/context.ts";
  import { beadMatcher, facetCounts, hasQuery, isFilterActive, type FilterContext } from "../lib/filter.ts";
  import { boardFocus, clearFilters, filters, filterUi } from "../lib/filters.svelte.ts";
  import { measureCards, motionTokens, playFlip, reducedMotion, type Rects } from "../lib/flip.ts";
  import { isFolded, visibleSlot } from "../lib/folds.ts";
  import { foldState, setFolds } from "../lib/folds.svelte.ts";
  import { isTypingTarget, registerCommands } from "../lib/keyboard.ts";
  import { linkFor } from "../lib/links.ts";
  import { groupKey, headerParent, nestParent, slotRowIndex } from "../lib/nesting.ts";
  import { holdKey } from "../lib/peek-hold.ts";
  import {
    peekAnchor,
    peekGroups,
    peekMarks,
    peekRelations,
    peekTargets,
    type PeekTarget,
    type PeekView,
  } from "../lib/peek.ts";
  import { undoDelete } from "../lib/pending-delete.svelte.ts";
  import { showToast } from "../lib/toasts.svelte.ts";
  import { focusedBeadId, openBead, ui } from "../lib/ui.svelte.ts";
  import Card from "./Card.svelte";
  import FilterBar from "./FilterBar.svelte";
  import Lane from "./Lane.svelte";
  import PeekBar from "./PeekBar.svelte";
  import PeekLines, { type Pill } from "./PeekLines.svelte";

  const { store, config } = getApp();

  let now = $state(Date.now());
  let showDeferred = $state(untrack(() => config.board.showDeferred));
  const opts = $derived(boardOptions(config, showDeferred, now));

  // ── Search and filters (state in lib/filters.svelte.ts, logic in lib/filter.ts) ──
  const filterCtx = $derived<FilterContext>({
    byId: store.index.byId,
    bucketPrefix: config.buckets.prefix,
    links: config.links,
  });
  const filtering = $derived(isFilterActive(filters));
  /** A search widens the board: closed matches of any age, deferred matches even when hidden. */
  const searching = $derived(hasQuery(filters));
  const view = $derived(
    buildBoard(
      store.beads.values(),
      opts,
      filtering ? { match: beadMatcher(filters, filterCtx), widen: searching } : null,
      foldState.overrides,
    ),
  );
  const matches = $derived(view.lanes.reduce((n, lv) => n + lv.items.length, 0));
  const total = $derived(view.lanes.reduce((n, lv) => n + lv.total, 0));
  /** Popover counts, only while one is open. */
  const facets = $derived(
    filterUi.open === null
      ? null
      : facetCounts(
          [...store.beads.values()].filter((b) => inScope(b, opts, searching)),
          filters,
          filterCtx,
        ),
  );

  let boardEl = $state<HTMLElement>();

  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  // ── Focus ────────────────────────────────────────────────────────────────
  // ui.focusId is the logical focus: a card's bead id, or a group header's key
  // (hdr:<parentId>:<laneKey>). It always names a stop of a shown row; subtasks
  // folded away have none. The DOM follows it while the user is working on the
  // board (wantDomFocus), including after a card re-renders in another lane or a
  // dialog closes.

  const activeId = $derived(findStop(view, ui.focusId) ? ui.focusId : firstStop(view));
  let lastPos: [number, number] | null = null;
  let wantDomFocus = false;

  $effect(() => {
    const at = findStop(view, ui.focusId);
    if (at) {
      lastPos = at;
    } else if (ui.focusId !== null && store.loaded && ui.openId === null) {
      // The focused card left the board (closed out of the window, hidden, deleted), or it
      // is a subtask that was folded away: then focus goes to its group head.
      const head = groupHead(view, ui.focusId);
      const next = head !== null && findStop(view, head) ? head : refocusAfter(view, lastPos);
      untrack(() => (ui.focusId = next));
    }
  });

  function cardEl(id: string): HTMLElement | null {
    return boardEl?.querySelector<HTMLElement>(`.lanes [data-id="${CSS.escape(id)}"]`) ?? null;
  }

  function syncDomFocus(): void {
    if (!wantDomFocus || drag || ui.openId !== null || ui.helpOpen || ui.focusId === null) return;
    const el = cardEl(ui.focusId);
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  $effect(() => {
    void [view, ui.focusId, ui.openId, ui.helpOpen];
    void tick().then(syncDomFocus);
  });

  function focusCard(id: string | null): void {
    if (id === null) return;
    ui.focusId = id;
    if (ui.openId !== null) ui.openId = headerParent(id) ?? id; // the modal follows j/k
    wantDomFocus = true;
    void tick().then(() => {
      syncDomFocus();
      if (ui.focusId) cardEl(ui.focusId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  // The search input hands focus back here on Enter (first match) and Esc.
  $effect(() => {
    boardFocus.to = (where) => {
      const id = where === "first" ? firstStop(view) : activeId;
      if (id) focusCard(id);
    };
    return () => {
      boardFocus.to = () => {};
    };
  });

  function moveFocus(dir: FocusMove): void {
    focusCard(moveWithinLane(view, ui.focusId, dir));
  }

  /** h / l: the nearest card by height in the next non-empty lane. */
  function focusLane(dir: -1 | 1): void {
    const at = findStop(view, ui.focusId);
    if (!at) return focusCard(firstStop(view));
    const li = neighbourLane(view, at[0], dir);
    const stops = view.lanes[li]?.stops;
    if (!stops?.[0]) return;
    const cur = ui.focusId ? cardEl(ui.focusId)?.getBoundingClientRect() : undefined;
    const y = cur ? cur.top + cur.height / 2 : 0;
    let best = stops[0];
    let bestD = Infinity;
    for (const id of stops) {
      const r = cardEl(id)?.getBoundingClientRect();
      if (!r) continue;
      const d = Math.abs(r.top + r.height / 2 - y);
      if (d < bestD) [best, bestD] = [id, d];
    }
    focusCard(best);
  }

  // ── Moving cards ─────────────────────────────────────────────────────────

  /** Starting rects for the next FLIP, replacing measured ones (a drop starts from the ghost). */
  let flipOverride: Rects | null = null;

  function moveTo(id: string, to: number, from?: DOMRect): void {
    const bead = store.beads.get(id);
    const lv = view.lanes[to];
    if (!bead || !lv || laneIndexFor(bead.status, config.board.lanes) === to) return;
    // A subtask dropped into a folded group opens it, so you can see where it landed.
    const parent = nestParent(bead, view.byId);
    if (parent) {
      const group = groupKey(parent.id, lv.lane.key);
      if (isFolded(foldState.overrides, group, lv.lane.key)) setFolds([group], false);
    }
    flipOverride = from ? new Map([[id, from]]) : null;
    showToast(`${id} → ${lv.lane.name}`);
    void store.mutate({ op: "status", id, status: lv.lane.write });
    focusCard(id);
  }

  function moveFocused(dir: -1 | 1): void {
    const id = ui.focusId;
    const at = findCard(view, id);
    if (!id || !at) return;
    const to = at[0] + dir;
    if (to >= 0 && to < view.lanes.length) moveTo(id, to);
  }

  // ── Drag and drop (pointer events) ───────────────────────────────────────

  interface Drag {
    id: string;
    pointerId: number;
    from: number;
    over: number;
    active: boolean;
    startX: number;
    startY: number;
    x: number;
    y: number;
    /** Pointer offset inside the card. */
    offX: number;
    offY: number;
    w: number;
    h: number;
    source: DOMRect;
  }

  let drag = $state<Drag | null>(null);
  let laneRects: { left: number; right: number }[] = [];
  let ghostEl = $state<HTMLElement>();
  let suppressClick = false;
  const dragBead = $derived(drag?.active ? (store.beads.get(drag.id) ?? null) : null);

  // ── Dependency peek: hold r (logic in lib/peek.ts, hold lifecycle in lib/peek-hold.ts) ──
  let held = $state(false);
  let hoverId = $state<string | null>(null);
  let pills = $state<Record<string, Pill>>({});
  const peekOn = $derived(held && !drag?.active && ui.openId === null && !ui.helpOpen);

  $effect(() =>
    holdKey(window, document, {
      key: "r",
      enabled: () => !drag?.active && ui.openId === null && !ui.helpOpen,
      isTyping: isTypingTarget,
      onChange: (h) => (held = h),
    }),
  );

  const peekAnchorId = $derived(peekOn ? peekAnchor(view, hoverId, ui.focusId) : null);
  const peekRels = $derived(peekAnchorId === null ? null : peekRelations(peekAnchorId, store.index));
  const peekTargetList = $derived<PeekTarget[]>(peekRels ? peekTargets(view, peekRels) : []);
  const peekView = $derived<PeekView | null>(
    peekAnchorId !== null && peekRels
      ? {
          anchor: peekAnchorId,
          marks: peekMarks(peekTargetList, peekAnchorId),
          spotlight: peekRels.size > 0,
        }
      : null,
  );
  const peekEnds = $derived(peekView ? [...peekView.marks].map(([id, m]) => ({ id, role: m.role })) : []);
  const peekBead = $derived(peekView ? (store.beads.get(peekView.anchor) ?? null) : null);

  $effect(() => {
    if (!peekView && Object.keys(pills).length > 0) pills = {};
  });

  /**
   * The pointer's card is the anchor. While r is held, only another card replaces it: the gaps, a lane
   * pill, the bar and leaving the board keep it, so the peek never drops out from under the pointer.
   */
  function onPeekPointer(e: PointerEvent): void {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("[data-peek-jump]")) return;
    const id = e.target.closest<HTMLElement>(".lanes [data-id]")?.dataset["id"] ?? null;
    if (id !== null || !held) hoverId = id;
  }

  function onPeekLeave(): void {
    if (!held) hoverId = null;
  }

  function pickPeek(stop: string): void {
    hoverId = null;
    focusCard(stop);
  }
  const dropSlot = $derived.by(() => {
    if (!drag?.active || !dragBead || drag.over === drag.from) return null;
    const lv = view.lanes[drag.over];
    if (!lv) return null;
    const parentId = nestParent(dragBead, view.byId)?.id ?? null;
    const at = slotRowIndex(lv.rows, dropIndex(view, dragBead, drag.over, now), parentId);
    const index = visibleSlot(lv.rows, lv.visible, at);
    return { lane: drag.over, index, height: drag.h };
  });

  // ── Card motion (FLIP); after dropSlot, which it tracks ─────────────────

  let before: Rects = new Map();
  /** The filter the last FLIP saw. A filter change can add or drop many cards at once, so it skips the animation. */
  let flipFilter = "";
  $effect.pre(() => {
    void [view, dropSlot];
    untrack(() => {
      if (boardEl) before = measureCards(boardEl);
    });
  });
  $effect(() => {
    void [view, dropSlot];
    untrack(() => {
      const sig = JSON.stringify(filters);
      const filterChanged = sig !== flipFilter;
      flipFilter = sig;
      if (!filterChanged && boardEl && before.size > 0) playFlip(boardEl, before, flipOverride);
      flipOverride = null;
    });
  });

  function laneAt(x: number): number {
    let best = 0;
    let bestD = Infinity;
    laneRects.forEach((r, i) => {
      const d = x < r.left - 6 ? r.left - 6 - x : x > r.right + 6 ? x - r.right - 6 : 0;
      if (d < bestD) [best, bestD] = [i, d];
    });
    return best;
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || drag || !(e.target instanceof Element)) return;
    if (e.target.closest("button, a, input, select, textarea")) return;
    const el = e.target.closest<HTMLElement>(".lanes [data-id]");
    const id = el?.dataset["id"];
    const at = findCard(view, id ?? null);
    if (!el || !id || !at) return;
    const r = el.getBoundingClientRect();
    drag = {
      id,
      pointerId: e.pointerId,
      from: at[0],
      over: at[0],
      active: false,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      offX: e.clientX - r.left,
      offY: e.clientY - r.top,
      w: r.width,
      h: r.height,
      source: r,
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onDragKey, true);
  }

  function onPointerMove(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
      laneRects = [...(boardEl?.querySelectorAll(".lanes [data-lane]") ?? [])].map((l) => l.getBoundingClientRect());
      drag.active = true;
      ui.focusId = drag.id;
      document.documentElement.classList.add("is-dragging");
      window.getSelection()?.removeAllRanges();
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    const over = laneAt(e.clientX);
    if (over !== drag.over) drag.over = over;
  }

  function onPointerUp(e: PointerEvent): void {
    if (drag && e.pointerId === drag.pointerId) endDrag(true);
  }

  function onPointerCancel(e: PointerEvent): void {
    if (drag && e.pointerId === drag.pointerId) endDrag(false);
  }

  function onDragKey(e: KeyboardEvent): void {
    if (!drag?.active) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") endDrag(false);
  }

  function endDrag(commit: boolean): void {
    const d = drag;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    window.removeEventListener("keydown", onDragKey, true);
    document.documentElement.classList.remove("is-dragging");
    if (!d?.active) {
      drag = null;
      return;
    }
    suppressClick = true;
    setTimeout(() => (suppressClick = false));
    wantDomFocus = true;
    const ghost = ghostEl?.getBoundingClientRect();
    if (commit && d.over !== d.from) {
      drag = null;
      moveTo(d.id, d.over, ghost);
      return;
    }
    // Cancelled or dropped back in its own lane: glide home.
    if (!ghostEl || !ghost || reducedMotion()) {
      drag = null;
      void tick().then(syncDomFocus);
      return;
    }
    const { duration, easing } = motionTokens(ghostEl);
    const anim = ghostEl.animate(
      [
        { transform: `translate(${ghost.left}px, ${ghost.top}px)` },
        { transform: `translate(${d.source.left}px, ${d.source.top}px)` },
      ],
      { duration, easing, fill: "forwards" },
    );
    anim.onfinish = anim.oncancel = () => {
      drag = null;
      void tick().then(syncDomFocus);
    };
  }

  // ── Delegated card events ────────────────────────────────────────────────

  function onClick(e: MouseEvent): void {
    if (suppressClick || !(e.target instanceof Element)) return;
    const chevron = e.target.closest<HTMLElement>("[data-fold]");
    if (chevron) {
      const group = chevron.dataset["fold"];
      const at = groupAt(view, chevron.closest<HTMLElement>("[data-id]")?.dataset["id"] ?? null);
      if (group && at) {
        const lv = view.lanes[at.lane];
        toggleGroup(at.lane, group);
        focusCard(lv ? headStop(lv, group) : null);
      }
      return;
    }
    const jump = e.target.closest<HTMLElement>("[data-peek-jump]")?.dataset["peekJump"];
    if (jump) {
      cardEl(jump)?.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: reducedMotion() ? "auto" : "smooth",
      });
      return;
    }
    if (e.target.closest("button, a")) return;
    // A group header opens its parent (and stays focused); a card opens itself.
    const el = e.target.closest<HTMLElement>(".lanes [data-id], .lanes [data-open]");
    const open = el?.dataset["open"];
    if (open) openBead(open, el?.dataset["id"]);
    else if (el?.dataset["id"]) openBead(el.dataset["id"]);
  }

  function onFocusIn(e: FocusEvent): void {
    const id = e.target instanceof HTMLElement ? e.target.dataset["id"] : undefined;
    if (id) {
      ui.focusId = id;
      wantDomFocus = true;
    }
  }

  function onFocusOut(e: FocusEvent): void {
    // Focus moved somewhere else on purpose (topbar, a dialog): stop pulling it back.
    if (e.relatedTarget instanceof Node && !boardEl?.contains(e.relatedTarget)) wantDomFocus = false;
  }

  $effect(() => {
    const el = boardEl;
    if (!el) return;
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("click", onClick);
    el.addEventListener("pointerover", onPeekPointer);
    el.addEventListener("pointermove", onPeekPointer);
    el.addEventListener("pointerleave", onPeekLeave);
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("click", onClick);
      el.removeEventListener("pointerover", onPeekPointer);
      el.removeEventListener("pointermove", onPeekPointer);
      el.removeEventListener("pointerleave", onPeekLeave);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      if (drag) endDrag(false);
    };
  });

  // ── Keyboard commands (keymap in lib/keys.ts) ────────────────────────────

  function focusedBead(): Bead | undefined {
    const id = focusedBeadId();
    return id ? store.beads.get(id) : undefined;
  }

  // ── Folding subtask groups (z a / z o / z c / z R / z M) ─────────────────

  function toggleGroup(lane: number, group: string): void {
    const key = view.lanes[lane]?.lane.key ?? "";
    setFolds([group], !isFolded(foldState.overrides, group, key));
  }

  /** The group under focus (a parent card, header or subtask): `true` closes it, `false` opens it, `null` toggles. */
  function foldFocused(folded: boolean | null): boolean {
    const at = groupAt(view, ui.focusId);
    if (!at) return false;
    if (folded === null) toggleGroup(at.lane, at.group);
    else setFolds([at.group], folded);
    return true;
  }

  /** Every group in the focused lane. */
  function foldLane(folded: boolean): boolean {
    const li = findStop(view, ui.focusId)?.[0];
    const lv = li === undefined ? undefined : view.lanes[li];
    if (!lv || lv.groups.size === 0) return false;
    setFolds([...lv.groups.keys()], folded);
    return true;
  }

  $effect(() =>
    registerCommands({
      "focus.down": () => moveFocus("down"),
      "focus.up": () => moveFocus("up"),
      "focus.first": () => moveFocus("first"),
      "focus.last": () => moveFocus("last"),
      "focus.left": () => focusLane(-1),
      "focus.right": () => focusLane(1),
      "card.open": () => {
        const id = activeId;
        if (!id) return false;
        // A group header opens its parent and stays focused.
        openBead(headerParent(id) ?? id, id);
      },
      "card.undo": () => undoDelete(),
      "fold.toggle": () => foldFocused(null),
      "fold.open": () => foldFocused(false),
      "fold.close": () => foldFocused(true),
      "fold.openAll": () => foldLane(false),
      "fold.closeAll": () => foldLane(true),
      "card.link": () => {
        const b = focusedBead();
        if (!b) return false;
        const link = linkFor(b, config.links);
        if (link) window.open(link.url, "_blank", "noopener");
        else showToast(`No external link for ${b.id}`);
      },
      "card.moveLeft": () => moveFocused(-1),
      "card.moveRight": () => moveFocused(1),
      "card.priority": (_e, seq) => {
        const b = focusedBead();
        const priority = Number(seq);
        if (!b || !(priority >= 0 && priority <= 4)) return false;
        if (b.priority === priority) return;
        showToast(`${b.id} → P${priority}`);
        void store.mutate({ op: "priority", id: b.id, priority });
      },
    }),
  );

  // ── Lane decorations ─────────────────────────────────────────────────────

  function emptyText(li: number): { title: string; text: string; quiet?: boolean } | null {
    if (filtering) return matches === 0 ? null : { title: "No matches", text: "", quiet: true };
    if (li === view.doneLane)
      return { title: "Nothing closed", text: `in the last ${config.board.doneWindowDays} days` };
    if (li === view.deferredLane && !showDeferred && view.deferredCount > 0)
      return { title: "Nothing ready", text: `${view.deferredCount} deferred` };
    return { title: "Empty", text: "Drag a card here" };
  }
</script>

<FilterBar {matches} {total} {facets} />
<main class="board" bind:this={boardEl} style:--lane-count={view.lanes.length}>
  <div class="lanes">
    {#each view.lanes as lv, li (lv.lane.key)}
      <Lane
        {lv}
        {now}
        {activeId}
        dragId={drag?.active ? drag.id : null}
        over={dropSlot?.lane === li}
        slot={dropSlot?.lane === li ? dropSlot : null}
        {filtering}
        note={li === view.doneLane ? (searching ? "all time" : `last ${config.board.doneWindowDays} days`) : undefined}
        deferred={li === view.deferredLane && !searching
          ? { count: view.deferredCount, shown: showDeferred, toggle: () => (showDeferred = !showDeferred) }
          : null}
        empty={emptyText(li)}
        peek={peekView}
        pill={peekView ? (pills[lv.lane.key] ?? null) : null}
      />
    {/each}
  </div>
  {#if boardEl && peekView}
    <PeekLines {boardEl} anchor={peekView.anchor} ends={peekEnds} bind:pills />
  {/if}
  {#if !store.loaded}
    <p class="loading">{store.syncError ?? "Loading beads…"}</p>
  {:else if filtering && matches === 0}
    <div class="no-match" role="status">
      <strong>No beads match</strong>
      <button
        type="button"
        onclick={() => {
          clearFilters();
          filterUi.open = null;
        }}>Clear all</button
      >
    </div>
  {/if}
  {#if drag?.active && dragBead}
    <div
      class="drag-ghost"
      bind:this={ghostEl}
      style:width="{drag.w}px"
      style:transform="translate({drag.x - drag.offX}px, {drag.y - drag.offY}px)"
    >
      <div class="tilt"><Card bead={dragBead} {now} ghost /></div>
    </div>
  {/if}
</main>
{#if peekView && peekBead}
  <PeekBar anchor={peekBead} groups={peekGroups(peekTargetList)} byId={store.beads} onpick={pickPeek} />
{/if}

<style>
  .board {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow-x: auto;
    /* The lanes scroll on their own; the board itself only ever scrolls sideways. */
    overflow-y: hidden;
  }
  .lanes {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(var(--lane-count, 4), minmax(236px, 1fr));
    gap: 12px;
    padding: 14px 16px 16px;
  }
  .loading {
    position: absolute;
    inset: 40% 0 auto;
    margin: 0;
    color: var(--text-subtle);
    text-align: center;
  }
  .no-match {
    position: absolute;
    inset: 38% 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    pointer-events: none;
    color: var(--text-muted);
    font-size: 14px;
  }
  .no-match strong {
    font-weight: var(--strong-weight);
  }
  .no-match button {
    pointer-events: auto;
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text);
    font-size: 13px;
    cursor: pointer;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  .no-match button:hover {
    border-color: var(--text-subtle);
  }
  .drag-ghost {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 60;
    pointer-events: none;
    will-change: transform;
  }
  .tilt {
    rotate: 1.25deg;
    scale: 1.02;
  }
</style>
