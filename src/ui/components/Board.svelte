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
    firstCard,
    laneIndexFor,
    moveWithinLane,
    neighbourLane,
    refocusAfter,
    type FocusMove,
  } from "../lib/board.ts";
  import { getApp } from "../lib/context.ts";
  import { measureCards, motionTokens, playFlip, reducedMotion, type Rects } from "../lib/flip.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { linkFor } from "../lib/links.ts";
  import { showToast } from "../lib/toasts.svelte.ts";
  import { openBead, ui } from "../lib/ui.svelte.ts";
  import Card from "./Card.svelte";
  import Lane from "./Lane.svelte";

  const { store, config } = getApp();

  let now = $state(Date.now());
  let showDeferred = $state(untrack(() => config.board.showDeferred));
  const view = $derived(buildBoard(store.beads.values(), boardOptions(config, showDeferred, now)));

  let boardEl = $state<HTMLElement>();

  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  // ── Focus ────────────────────────────────────────────────────────────────
  // ui.focusId is the logical focus. The DOM follows it while the user is
  // working on the board (wantDomFocus), including after a card re-renders in
  // another lane or a dialog closes.

  const activeId = $derived(findCard(view, ui.focusId) ? ui.focusId : firstCard(view));
  let lastPos: [number, number] | null = null;
  let wantDomFocus = false;

  $effect(() => {
    const at = findCard(view, ui.focusId);
    if (at) {
      lastPos = at;
    } else if (ui.focusId !== null && store.loaded && ui.openId === null) {
      // The focused card left the board (closed out of the window, hidden, deleted).
      const next = refocusAfter(view, lastPos);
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
    if (ui.openId !== null) ui.openId = id; // the modal follows j/k
    wantDomFocus = true;
    void tick().then(() => {
      syncDomFocus();
      if (ui.focusId) cardEl(ui.focusId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  function moveFocus(dir: FocusMove): void {
    focusCard(moveWithinLane(view, ui.focusId, dir));
  }

  /** h / l: the nearest card by height in the next non-empty lane. */
  function focusLane(dir: -1 | 1): void {
    const at = findCard(view, ui.focusId);
    if (!at) return focusCard(firstCard(view));
    const li = neighbourLane(view, at[0], dir);
    const items = view.lanes[li]?.items;
    if (!items?.[0]) return;
    const cur = ui.focusId ? cardEl(ui.focusId)?.getBoundingClientRect() : undefined;
    const y = cur ? cur.top + cur.height / 2 : 0;
    let best = items[0].id;
    let bestD = Infinity;
    for (const b of items) {
      const r = cardEl(b.id)?.getBoundingClientRect();
      if (!r) continue;
      const d = Math.abs(r.top + r.height / 2 - y);
      if (d < bestD) [best, bestD] = [b.id, d];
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
  const dropSlot = $derived.by(() => {
    if (!drag?.active || !dragBead || drag.over === drag.from) return null;
    return { lane: drag.over, index: dropIndex(view, dragBead, drag.over, now), height: drag.h };
  });

  // ── Card motion (FLIP); after dropSlot, which it tracks ─────────────────

  let before: Rects = new Map();
  $effect.pre(() => {
    void [view, dropSlot];
    untrack(() => {
      if (boardEl) before = measureCards(boardEl);
    });
  });
  $effect(() => {
    void [view, dropSlot];
    untrack(() => {
      if (boardEl && before.size > 0) playFlip(boardEl, before, flipOverride);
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
    if (e.target.closest("button, a")) return;
    const id = e.target.closest<HTMLElement>(".lanes [data-id]")?.dataset["id"];
    if (id) openBead(id);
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
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("click", onClick);
      el.removeEventListener("focusin", onFocusIn);
      el.removeEventListener("focusout", onFocusOut);
      if (drag) endDrag(false);
    };
  });

  // ── Keyboard commands (keymap in lib/keys.ts) ────────────────────────────

  function focusedBead(): Bead | undefined {
    const id = ui.openId ?? ui.focusId;
    return id ? store.beads.get(id) : undefined;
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
        openBead(id);
      },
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

  function emptyText(li: number): { title: string; text: string } {
    if (li === view.doneLane)
      return { title: "Nothing closed", text: `in the last ${config.board.doneWindowDays} days` };
    if (li === view.deferredLane && !showDeferred && view.deferredCount > 0)
      return { title: "Nothing ready", text: `${view.deferredCount} deferred` };
    return { title: "Empty", text: "Drag a card here" };
  }
</script>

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
        note={li === view.doneLane ? `last ${config.board.doneWindowDays} days` : undefined}
        deferred={li === view.deferredLane
          ? { count: view.deferredCount, shown: showDeferred, toggle: () => (showDeferred = !showDeferred) }
          : null}
        empty={emptyText(li)}
      />
    {/each}
  </div>
  {#if !store.loaded}
    <p class="loading">{store.syncError ?? "Loading beads…"}</p>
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

<style>
  .board {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow-x: auto;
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
