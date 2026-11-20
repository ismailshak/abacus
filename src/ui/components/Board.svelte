<!--
  The kanban board: lanes, keyboard focus, drag and drop, and card motion.
  Moving a card (drag or keyboard) only changes its status, to the lane's `write`.
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import type { Bead } from "../../shared/types.ts";
  import { openExternal } from "../lib/external.ts";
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
  import { registerContextTarget } from "../lib/context-menu.ts";
  import { laneFromSeq, linkToCopy } from "../lib/bead-commands.ts";
  import { copyWithToast, pageBase } from "../lib/copy.ts";
  import {
    assigneeKey,
    beadMatcher,
    bucketKeys,
    epicFor,
    facetCounts,
    hasQuery,
    isFilterActive,
    type FilterContext,
  } from "../lib/filter.ts";
  import { boardFocus, clearFilters, filters, filterUi } from "../lib/filters.svelte.ts";
  import { measureCards, motionTokens, playFlip, reducedMotion, type Rects } from "../lib/flip.ts";
  import { isFolded, visibleSlot } from "../lib/folds.ts";
  import { foldState, setFolds } from "../lib/folds.svelte.ts";
  import { domFocusTarget, followsAfterFocusOut, modalFocusStep, shouldRestore } from "../lib/modal-focus.ts";
  import { isPlainPress } from "../lib/pointer.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import { linkFor } from "../lib/links.ts";
  import type { BeadFacts } from "../lib/menu-spec.ts";
  import { groupKey, headerParent, nestParent, slotRowIndex } from "../lib/nesting.ts";
  import { undoDelete } from "../lib/pending-delete.svelte.ts";
  import { showToast } from "../lib/toasts.svelte.ts";
  import { graphHook } from "../lib/open-graph.ts";
  import { closeBead, focusedBeadId, openBead, ui } from "../lib/ui.svelte.ts";
  import Card from "./Card.svelte";
  import FilterBar from "./FilterBar.svelte";
  import Lane from "./Lane.svelte";

  const { store, config } = getApp();

  let now = $state(Date.now());
  // The lane's own toggle overrides the setting until the setting is saved again.
  let showDeferred = $derived(config.board.showDeferred);
  const opts = $derived(boardOptions(config, showDeferred, now));

  // ── Search and filters (state in lib/filters.svelte.ts, logic in lib/filter.ts) ──
  const filterCtx = $derived<FilterContext>({
    byId: store.index.byId,
    buckets: config.buckets,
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
    const id = domFocusTarget({
      want: wantDomFocus,
      dragging: drag !== null,
      openId: ui.openId,
      helpOpen: ui.helpOpen,
      focusId: ui.focusId,
    });
    if (id === null) return;
    const el = cardEl(id);
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  // The logical focus while the modal is open, handed back once the dialog's own restore on close
  // has run (lib/modal-focus.ts).
  let modalFocus: string | null = null;
  $effect(() => {
    void [view, ui.focusId, ui.openId, ui.helpOpen];
    const step = modalFocusStep(modalFocus, { openId: ui.openId, focusId: ui.focusId });
    modalFocus = step.remembered;
    const id = step.restore;
    if (id !== null) {
      setTimeout(() => {
        if (!shouldRestore({ modalOpen: ui.openId !== null, onBoard: !!findStop(view, id) })) return;
        ui.focusId = id;
        wantDomFocus = true;
        syncDomFocus();
      });
      return;
    }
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
      if (isFolded(foldState.overrides, group)) setFolds([group], false);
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

  // ── The graph around a card: r (lib/graph) ──
  /** The card under the pointer, and when the pointer or the focus last moved, so r picks whichever moved last. */
  let hoverId: string | null = null;
  let hoverAt = 0;
  let focusAt = 0;

  function onHover(e: PointerEvent): void {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>(".lanes [data-id]");
    // A group header stands for its parent.
    hoverId = el ? (el.dataset["open"] ?? el.dataset["id"] ?? null) : null;
    hoverAt = performance.now();
  }

  function onHoverLeave(): void {
    hoverId = null;
  }

  /** r: the open bead's graph, else the hovered card's when the pointer moved since the focus did, else the focused card's. */
  function graphTarget(): string | null {
    if (ui.openId !== null) return ui.openId;
    if (hoverId !== null && hoverAt >= focusAt && store.beads.has(hoverId)) return hoverId;
    return focusedBeadId();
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
    // A Ctrl-click is macOS's right-click: the context menu's, not a drag (lib/pointer.ts).
    if (!isPlainPress(e) || drag || !(e.target instanceof Element)) return;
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
    // The button came up where we never saw it (a Ctrl-click's context menu took the pointer up).
    if (e.buttons === 0) return endDrag(false);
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
        toggleGroup(group);
        focusCard(lv ? headStop(lv, group) : null);
      }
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
      focusAt = performance.now();
      wantDomFocus = true;
    }
  }

  function onFocusOut(e: FocusEvent): void {
    const to = e.relatedTarget;
    wantDomFocus = followsAfterFocusOut(
      wantDomFocus,
      !(to instanceof Node) ? null : boardEl?.contains(to) ? "board" : "outside",
    );
  }

  $effect(() => {
    const el = boardEl;
    if (!el) return;
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("click", onClick);
    el.addEventListener("pointermove", onHover);
    el.addEventListener("pointerleave", onHoverLeave);
    el.addEventListener("focusin", onFocusIn);
    el.addEventListener("focusout", onFocusOut);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("click", onClick);
      el.removeEventListener("pointermove", onHover);
      el.removeEventListener("pointerleave", onHoverLeave);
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

  function toggleGroup(group: string): void {
    setFolds([group], !isFolded(foldState.overrides, group));
  }

  /** The group under focus (a parent card, header or subtask): `true` closes it, `false` opens it, `null` toggles. */
  function foldFocused(folded: boolean | null): boolean {
    const at = groupAt(view, ui.focusId);
    if (!at) return false;
    if (folded === null) toggleGroup(at.group);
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
        if (link) openExternal(link.url);
        else showToast(`No external link for ${b.id}`);
      },
      "card.copyId": () => {
        const b = focusedBead();
        if (!b) return false;
        void copyWithToast(b.id, b.id);
      },
      "card.copyLink": () => {
        const b = focusedBead();
        if (!b) return false;
        void copyWithToast(linkToCopy(b, config.links, pageBase()).url, `link to ${b.id}`);
      },
      "card.moveTo": (_e, seq) => {
        const id = focusedBeadId();
        const to = laneFromSeq(seq, view.lanes.length);
        if (!id || to === null) return false;
        moveTo(id, to);
      },
      "filter.thisEpic": () => {
        const b = focusedBead();
        const epic = b ? epicFor(b, store.index.byId) : null;
        if (!b) return false;
        if (epic === null) showToast(`${b.id} has no epic`);
        else filters.epics = [epic];
      },
      "filter.thisBucket": () => {
        const b = focusedBead();
        if (b) filters.buckets = bucketKeys(b, config.buckets);
        else return false;
      },
      "filter.thisType": () => {
        const b = focusedBead();
        if (b) filters.types = [b.issue_type];
        else return false;
      },
      "filter.thisPriority": () => {
        const b = focusedBead();
        if (b) filters.priorities = [b.priority];
        else return false;
      },
      "filter.thisAssignee": () => {
        const b = focusedBead();
        if (b) filters.assignees = [assigneeKey(b)];
        else return false;
      },
      "card.graph": () => {
        const id = graphTarget();
        if (id === null || !store.beads.has(id)) return false;
        if (ui.openId !== null) closeBead();
        graphHook.aroundBead(id);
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

  // ── Right-click menus (lib/context-menu.ts) ─────────────────────────────

  function beadFacts(id: string): BeadFacts | null {
    const b = store.beads.get(id);
    if (!b) return null;
    return {
      lanes: view.lanes.map((lv) => lv.lane.name),
      lane: laneIndexFor(b.status, config.board.lanes),
      priority: b.priority,
      hasLink: linkFor(b, config.links) !== null,
    };
  }

  /** Focus a card or header for its menu, so r and the card commands act on it rather than the hovered one. */
  function focusForMenu(id: string): boolean {
    if (!findStop(view, id)) return false;
    focusCard(id);
    focusAt = performance.now();
    return true;
  }

  $effect(() => {
    const offCard = registerContextTarget("card", (el) => {
      const id = el.dataset["id"];
      const at = id === undefined ? null : findStop(view, id);
      if (id === undefined || !at || !boardEl?.contains(el)) return null;
      const beadId = headerParent(id) ?? id;
      const focus = () => focusForMenu(id) && store.beads.has(beadId);
      // A group's head (its parent card, or a header standing in for it) offers the group's folds too.
      const lv = view.lanes[at[0]];
      const group = groupAt(view, id)?.group;
      const info = group === undefined ? undefined : lv?.groups.get(group);
      if (lv && group !== undefined && info && headStop(lv, group) === id)
        return { id: beadId, focus, target: { kind: "header", folded: info.folded, bead: beadFacts(beadId) } };
      const bead = beadFacts(id);
      // Anything else in a group is a subtask under it.
      return bead ? { id, focus, target: { kind: "card", bead, inGroup: group !== undefined } } : null;
    });
    const offLane = registerContextTarget("lane", (el) => {
      const li = view.lanes.findIndex((lv) => lv.lane.key === el.dataset["lane"]);
      const lv = view.lanes[li];
      if (!lv) return null;
      const hasGroups = lv.groups.size > 0;
      const focus = () => {
        // z R and z M act on the focused lane.
        if (hasGroups && findStop(view, ui.focusId)?.[0] !== li) focusCard(lv.stops[0] ?? null);
        return true;
      };
      return { focus, target: { kind: "lane", hasGroups, filtering } };
    });
    const offBoard = registerContextTarget("board", () => ({
      focus: () => true,
      target: { kind: "board", filtering },
    }));
    return () => {
      offCard();
      offLane();
      offBoard();
    };
  });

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
<main class="board" data-ctx="board" bind:this={boardEl} style:--lane-count={view.lanes.length}>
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
      />
    {/each}
  </div>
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
    cursor: var(--pointer);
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
