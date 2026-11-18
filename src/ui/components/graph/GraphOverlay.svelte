<!--
  The dependency graph, as a full-viewport overlay over whichever view is open (w-l71
  decision 5). Shows `graph.scope` (lib/graph/graph.svelte.ts): an epic as a top-down tree
  with outside neighbours as ghosts, or the neighbourhood of one bead. Esc closes.

  Pipeline: model.ts (which beads, which edges) -> layout.ts + ELK in a worker for an epic,
  around.ts by hand for a bead (positions, tree buses, link curves) -> this component: an SVG for the lines under absolutely placed
  HTML nodes (GraphNode), both inside one "world" layer moved by the pan/zoom transform.

  Keys (scope "graph", lib/keys.ts): hjkl/arrows move focus spatially, Enter opens the bead
  modal, c centres on the focused bead, e goes to its epic, u goes up a scope, f fits,
  +/- zoom, 1/2 show one or two hops around a bead, x shows or hides closed beads. Mouse: scrolling (wheel or trackpad) and a pinch zoom at the pointer; a sideways scroll,
  Shift+wheel, middle-button drag (or dragging the empty canvas) pan. Hovering a node focuses it. With the bead modal open on top, hjkl keep moving through the graph.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { epicOf as epicBeadOf, shortTitle } from "../../lib/bead-info.ts";
  import { getApp } from "../../lib/context.ts";
  import { elkRunner } from "../../lib/graph/elk.ts";
  import { closeGraph, graph, graphClosed, openGraph, setGraphShowClosed } from "../../lib/graph/graph.svelte.ts";
  import { linkedKinds } from "../../lib/graph/linked.ts";
  import { aroundCounts, aroundRoles, layoutFor, roleLabel } from "../../lib/graph/around.ts";
  import type { GraphLayout, Rect } from "../../lib/graph/layout.ts";
  import {
    buildGraph,
    epicOf,
    parentScope,
    scopeFor,
    type EdgeKind,
    type GraphModel,
    type GraphScope,
  } from "../../lib/graph/model.ts";
  import {
    fitView,
    moveFocus,
    reveal,
    wheelIntent,
    wheelZoomFactor,
    zoomAt,
    type Dir,
    type View,
    type WheelIntent,
  } from "../../lib/graph/nav.ts";
  import { linkToCopy } from "../../lib/bead-commands.ts";
  import { registerContextTarget } from "../../lib/context-menu.ts";
  import { isNative } from "../../lib/native.ts";
  import { copyWithToast, pageBase } from "../../lib/copy.ts";
  import { currentScope, registerCommands } from "../../lib/keyboard.ts";
  import { readPref, writePref } from "../../lib/prefs.ts";
  import { tooltip } from "../../lib/tooltip.svelte.ts";
  import { openBead, ui } from "../../lib/ui.svelte.ts";
  import TypeIcon from "../TypeIcon.svelte";
  import GraphNode from "./GraphNode.svelte";

  const { store, config } = getApp();

  const keyOf = (s: GraphScope | null) => (s ? `${s.kind}:${s.id}:${s.kind === "bead" ? (s.hops ?? 1) : ""}` : "");

  const model = $derived(graph.scope ? buildGraph(graph.scope, store.index, { showClosed: graphClosed.shown }) : null);
  const root = $derived(model ? store.index.byId.get(model.root) : undefined);
  const up = $derived(model ? parentScope(model, store.index) : null);
  const upBead = $derived(up ? store.index.byId.get(up.id) : undefined);

  let layout = $state<GraphLayout | null>(null);
  /** The model `layout` was made from (the live one may be newer while ELK runs). */
  let laidOut = $state<GraphModel | null>(null);
  let failed = $state<string | null>(null);
  let view = $state<View>({ x: 0, y: 0, k: 1 });
  /** Ease programmatic moves (fit, follow focus); off while the wheel or a drag drives the view. */
  let animate = $state(false);
  let vw = $state(0);
  let vh = $state(0);
  let canvas = $state<HTMLDivElement>();
  let panning = $state(false);
  /** The scope the view was last fitted for; a new scope gets a fresh opening view. */
  let shownKey = "";

  let run = 0;
  $effect(() => {
    const m = model;
    if (!m) return;
    const mine = ++run;
    layoutFor(m, elkRunner()).then(
      (l) => {
        if (mine !== run) return;
        layout = l;
        laidOut = m;
        failed = null;
        if (import.meta.env.DEV)
          console.debug(`graph ${keyOf(m.scope)}: ${m.nodes.length} nodes, layout ${l.elkMs.toFixed(1)} ms`);
      },
      (e: unknown) => {
        if (mine === run) failed = e instanceof Error ? e.message : String(e);
      },
    );
  });

  /** Focus stays on a node of the graph: the root when the focused bead is not in it. */
  $effect(() => {
    if (laidOut && (graph.focus === null || !layout?.nodes.has(graph.focus))) graph.focus = laidOut.root;
  });

  /** A new scope's first layout: fit it, or when that would be too small to read, start at the focused bead. */
  $effect(() => {
    if (!layout || !laidOut || vw === 0 || vh === 0) return;
    const key = keyOf(laidOut.scope);
    if (key !== keyOf(graph.scope) || key === shownKey) return;
    const first = shownKey === "";
    shownKey = key;
    const fit = fitView(layout.width, layout.height, vw, vh);
    const r = graph.focus ? layout.nodes.get(graph.focus) : undefined;
    let next = fit;
    if (fit.k < 0.6 && r) {
      const k = 0.6;
      next = { k, x: vw / 2 - (r.x + r.w / 2) * k, y: Math.min(24, vh / 3 - (r.y + r.h / 2) * k) };
    }
    animate = !first;
    view = next;
  });

  // Keep DOM focus on the focused node, so the ring and screen readers follow. A frame late:
  // a closing bead modal (native <dialog>) hands focus back to its opener first.
  $effect(() => {
    const id = graph.focus;
    if (!layout || id === null || ui.openId !== null) return;
    const frame = requestAnimationFrame(() =>
      canvas?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  });

  function rectOf(id: string | null): Rect | undefined {
    return id === null ? undefined : layout?.nodes.get(id);
  }

  function move(dir: Dir): boolean {
    if (!layout || graph.focus === null) return false;
    const next = moveFocus(graph.focus, dir, layout.nodes);
    if (next === null) return true;
    graph.focus = next;
    follow(next);
    return true;
  }

  function follow(id: string): void {
    const r = rectOf(id);
    if (!r) return;
    animate = true;
    view = reveal(view, r, vw, vh);
  }

  function pick(id: string): void {
    graph.focus = id;
    openBead(id, ui.focusId ?? id);
  }

  function fit(): void {
    if (!layout) return;
    animate = true;
    view = fitView(layout.width, layout.height, vw, vh);
  }

  function zoom(factor: number): void {
    animate = true;
    view = zoomAt(view, factor, vw / 2, vh / 2);
  }

  function centre(): boolean {
    const id = graph.focus;
    if (id === null || !model) return false;
    if (id === model.root) return true;
    const next = scopeFor(id, store.index);
    openGraph(next.kind === "bead" && hops !== null ? { ...next, hops } : next, id);
    return true;
  }

  /** Around a bead: show one or two hops out. */
  function setHops(n: 1 | 2): boolean {
    const s = graph.scope;
    if (s?.kind !== "bead") return false;
    if ((s.hops ?? 1) !== n) openGraph({ kind: "bead", id: s.id, hops: n }, graph.focus ?? s.id);
    return true;
  }

  /** Show or hide closed beads; the graph changes, so refit once it is laid out again. */
  function toggleClosed(): boolean {
    setGraphShowClosed(!graphClosed.shown);
    shownKey = "";
    return true;
  }

  function toEpic(): boolean {
    const id = graph.focus;
    const epic = id === null ? null : epicOf(id, store.index);
    if (epic === null || id === null) return false;
    openGraph({ kind: "epic", id: epic }, id);
    return true;
  }

  function scopeUp(): boolean {
    if (!up || !model) return false;
    openGraph(up, model.root);
    return true;
  }

  onMount(() => {
    const before = document.activeElement;
    const off = registerCommands({
      "graph.down": () => move("down"),
      "graph.up": () => move("up"),
      "graph.left": () => move("left"),
      "graph.right": () => move("right"),
      "graph.open": () => {
        if (graph.focus === null) return false;
        pick(graph.focus);
      },
      "graph.centre": centre,
      "graph.epic": toEpic,
      "graph.scopeUp": scopeUp,
      "graph.toggleClosed": toggleClosed,
      "graph.fit": fit,
      "graph.hops1": () => setHops(1),
      "graph.hops2": () => setHops(2),
      "graph.zoomIn": () => zoom(1.25),
      "graph.zoomOut": () => zoom(0.8),
      "graph.close": closeGraph,
      // With the bead modal open over the graph, hjkl walk the graph and the modal follows.
      ...Object.fromEntries(
        (["down", "up", "left", "right"] as const).map((d) => [
          `focus.${d}`,
          () => {
            if (ui.openId === null || !move(d) || graph.focus === null) return false;
            openBead(graph.focus, ui.focusId ?? graph.focus);
          },
        ]),
      ),
    });
    return () => {
      off();
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  });

  // y y and y x copy the focused node's bead, as on the board; only while keys go to the graph, so the
  // bead modal's copies keep theirs when it is open on top.
  $effect(() =>
    registerCommands(
      {
        "card.copyId": () => {
          const b = graph.focus === null ? undefined : store.beads.get(graph.focus);
          if (!b) return false;
          void copyWithToast(b.id, b.id);
        },
        "card.copyLink": () => {
          const b = graph.focus === null ? undefined : store.beads.get(graph.focus);
          if (!b) return false;
          void copyWithToast(linkToCopy(b, config.links, pageBase()).url, `link to ${b.id}`);
        },
      },
      { when: () => currentScope() === "graph" },
    ),
  );

  // Right-click menus (lib/context-menu.ts): a node focuses it, as hovering does; the background has the view's commands.
  $effect(() => {
    const offNode = registerContextTarget("graph-node", (el) => {
      const id = el.dataset["id"];
      if (id === undefined || !model || !layout?.nodes.has(id)) return null;
      const epic = epicOf(id, store.index);
      const inEpic = graph.scope?.kind === "epic" && graph.scope.id === epic;
      return {
        id,
        target: { kind: "graph-node", isRoot: id === model.root, hasEpic: epic !== null && !inEpic },
        focus: () => {
          if (!layout?.nodes.has(id)) return false;
          graph.focus = id;
          return true;
        },
      };
    });
    const offCanvas = registerContextTarget("graph", () =>
      graph.scope === null
        ? null
        : {
            target: { kind: "graph", hops, showClosed: graphClosed.shown, canScopeUp: up !== null },
            focus: () => graph.scope !== null,
          },
    );
    return () => {
      offNode();
      offCanvas();
    };
  });

  // The wheel needs a non-passive listener to stop the page from scrolling. Scrolling
  // (mouse or trackpad) and a pinch zoom at the pointer; a sideways scroll pans (nav.ts wheelIntent).
  $effect(() => {
    const el = canvas;
    if (!el) return;
    let last: { intent: WheelIntent; at: number } | null = null;
    let prevAt = -Infinity;
    const onwheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.height : 1;
      const intent = wheelIntent({ deltaX: e.deltaX, deltaY: e.deltaY, ctrlKey: e.ctrlKey }, last, e.timeStamp);
      last = { intent, at: e.timeStamp };
      const since = e.timeStamp - prevAt;
      prevAt = e.timeStamp;
      animate = false;
      if (intent === "pan") {
        view = { ...view, x: view.x - e.deltaX * unit, y: view.y - e.deltaY * unit };
        return;
      }
      const factor = wheelZoomFactor(e.deltaY * unit, e.ctrlKey, since);
      view = zoomAt(view, factor, e.clientX - box.left, e.clientY - box.top);
    };
    el.addEventListener("wheel", onwheel, { passive: false });
    return () => el.removeEventListener("wheel", onwheel);
  });

  let last: { x: number; y: number } | null = null;
  function onpointerdown(e: PointerEvent): void {
    const target = e.target as Element;
    // A Ctrl-click is macOS's right-click: leave it to the context menu. Starting a pan here would preventDefault
    // the press, and WebKit then shows its own menu instead of sending the page a contextmenu event.
    if (target.closest(".legend") || e.ctrlKey) return;
    // Middle drag pans anywhere; left drag only from the empty canvas, so clicks on nodes still open them.
    if (e.button !== 1 && !(e.button === 0 && !target.closest(".node"))) return;
    e.preventDefault(); // no middle-click autoscroll
    canvas?.setPointerCapture(e.pointerId);
    last = { x: e.clientX, y: e.clientY };
    panning = true;
    animate = false;
  }
  function onpointermove(e: PointerEvent): void {
    if (!last) {
      hoverFocus(e);
      return;
    }
    // The button came up where we never saw it (a Ctrl-click's context menu took the pointer up).
    if (e.buttons === 0) return endPan(e);
    view = { ...view, x: view.x + e.clientX - last.x, y: view.y + e.clientY - last.y };
    last = { x: e.clientX, y: e.clientY };
  }
  /**
   * Hovering a node focuses it, as if the keyboard had moved there, so its links light up and hjkl
   * carry on from it. Only a real pointer move counts (not the view sliding under a still pointer),
   * and the view does not pan to follow.
   */
  function hoverFocus(e: PointerEvent): void {
    if (e.pointerType === "touch" || (e.movementX === 0 && e.movementY === 0)) return;
    const id = (e.target as Element | null)?.closest<HTMLElement>(".node[data-id]")?.dataset["id"];
    if (id !== undefined && id !== graph.focus && layout?.nodes.has(id)) graph.focus = id;
  }
  function endPan(e: PointerEvent): void {
    if (!last) return;
    last = null;
    panning = false;
    if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  }

  const laneOf = (status: string) => config.board.lanes.find((l) => l.statuses.includes(status))?.key ?? null;
  const statusName = (s: string) => config.statusNames[s] ?? s;
  function ghostEpic(id: string): string | null {
    const b = store.index.byId.get(id);
    const e = b ? epicBeadOf(b, store.index.byId) : null;
    return e ? shortTitle(e.title) : null;
  }

  /** Links touching the focused bead stand out; the rest step back while one does. */
  const hot = $derived.by(() => {
    const id = graph.focus;
    const links = layout?.links.filter((l) => l.edge.kind !== "child" && (l.edge.from === id || l.edge.to === id));
    return new Set(links?.map((l) => l.edge.id) ?? []);
  });

  const linked = $derived(linkedKinds(laidOut?.edges ?? [], graph.focus));

  const LEGEND: { kind: EdgeKind; label: string }[] = [
    { kind: "child", label: "Parent and child" },
    { kind: "blocks", label: "Blocks" },
    { kind: "related", label: "Related" },
    { kind: "discovered-from", label: "Discovered from" },
    { kind: "supersedes", label: "Supersedes" },
  ];
  const ARROWS: EdgeKind[] = ["blocks", "discovered-from", "supersedes"];
  const present = $derived(new Set(laidOut?.edges.map((e) => e.kind) ?? []));
  const LEGEND_PREF = "abacus.graph.legend";
  let legendOpen = $state(readPref(LEGEND_PREF) !== false);
  function toggleLegend(): void {
    legendOpen = !legendOpen;
    writePref(LEGEND_PREF, legendOpen);
  }
  const hasGhosts = $derived(laidOut?.nodes.some((n) => n.ghost) ?? false);

  // Around a bead: how far out, each neighbour's role, and the counts the old peek showed.
  const hops = $derived(graph.scope?.kind === "bead" ? (graph.scope.hops ?? 1) : null);
  const aroundBead = $derived(laidOut?.scope.kind === "bead" ? laidOut : null);
  const roles = $derived(aroundBead ? aroundRoles(aroundBead) : new Map<string, never>());
  const counts = $derived.by(() => {
    if (!aroundBead) return [];
    const c = aroundCounts(aroundBead);
    return [
      [c.blockers, "Blocked by"],
      [c.blocked, "Blocks"],
      [c.related, "Related"],
    ]
      .filter(([n]) => (n as number) > 0)
      .map(([n, label]) => `${label} ${n}`);
  });
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-label="Dependency graph{root ? `: ${root.title}` : ''}">
  <!-- In the app the bar sits where the title bar would, like the top bar: it drags the window and leaves room for the
       traffic lights. -->
  <header class="bar" data-tauri-drag-region={isNative ? "deep" : undefined}>
    <div class="where">
      {#if root}
        <TypeIcon type={root.issue_type} />
        <span class="title">{shortTitle(root.title)}</span>
        <span class="id">{root.id}</span>
      {/if}
      {#if laidOut}
        <span class="count">
          {laidOut.nodes.length} beads{#if laidOut.hiddenClosed > 0}
            · {laidOut.hiddenClosed} closed hidden{/if}
        </span>
      {/if}
      {#if aroundBead && counts.length > 0}
        <span class="count links">
          {#each counts as c (c)}<span>{c}</span>{/each}
        </span>
      {/if}
    </div>
    <div class="tools">
      {#if hops !== null}
        <div class="hops" role="group" aria-label="How far out">
          {#each [1, 2] as const as n (n)}
            <button
              type="button"
              class="tool"
              class:is-on={hops === n}
              aria-pressed={hops === n}
              onclick={() => setHops(n)}
              use:tooltip={{
                text: n === 1 ? "Direct neighbours only" : "Neighbours of neighbours too",
                command: `graph.hops${n}`,
                placement: "bottom",
              }}>{n === 1 ? "1 hop" : "2 hops"}</button
            >
          {/each}
        </div>
      {/if}
      <button
        type="button"
        class="tool"
        class:is-on={graphClosed.shown}
        aria-pressed={graphClosed.shown}
        onclick={toggleClosed}
        use:tooltip={{
          text: graphClosed.shown ? "Hide closed beads" : "Show closed beads",
          command: "graph.toggleClosed",
          placement: "bottom",
        }}>Closed</button
      >
      <button
        type="button"
        class="tool"
        disabled={!up}
        onclick={scopeUp}
        use:tooltip={{
          text: upBead ? `Up a scope: ${shortTitle(upBead.title)}` : "Up a scope",
          command: "graph.scopeUp",
          placement: "bottom",
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.5M3.8 7.5 8 3.3l4.2 4.2" /></svg>
        Up
      </button>
      <div class="zoom" role="group" aria-label="Zoom">
        <button
          type="button"
          class="tool icon"
          aria-label="Zoom out"
          onclick={() => zoom(0.8)}
          use:tooltip={{ text: "Zoom out", command: "graph.zoomOut", placement: "bottom" }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9" /></svg>
        </button>
        <span class="pct" aria-live="polite">{Math.round(view.k * 100)}%</span>
        <button
          type="button"
          class="tool icon"
          aria-label="Zoom in"
          onclick={() => zoom(1.25)}
          use:tooltip={{ text: "Zoom in", command: "graph.zoomIn", placement: "bottom" }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M8 3.5v9" /></svg>
        </button>
      </div>
      <button
        type="button"
        class="tool"
        onclick={fit}
        use:tooltip={{ text: "Fit the whole graph", command: "graph.fit", placement: "bottom" }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></svg
        >
        Fit
      </button>
      <button
        type="button"
        class="tool"
        onclick={closeGraph}
        use:tooltip={{ text: "Close the graph", command: "graph.close", placement: "bottom" }}>Esc</button
      >
    </div>
  </header>

  <div
    class="canvas"
    class:is-panning={panning}
    bind:this={canvas}
    data-ctx="graph"
    bind:clientWidth={vw}
    bind:clientHeight={vh}
    role="presentation"
    {onpointerdown}
    {onpointermove}
    onpointerup={endPan}
    onpointercancel={endPan}
    onauxclick={(e) => e.preventDefault()}
  >
    {#if !model}
      <p class="empty">This bead no longer exists.</p>
    {:else if failed}
      <p class="empty">Could not lay out the graph: {failed}</p>
    {:else if layout && laidOut}
      <div
        class="world"
        class:animate
        style:width="{layout.width}px"
        style:height="{layout.height}px"
        style:transform="translate({view.x}px, {view.y}px) scale({view.k})"
      >
        <svg class="lines" width={layout.width} height={layout.height} aria-hidden="true">
          <defs>
            {#each ARROWS as kind (kind)}
              <marker
                id="graph-arrow-{kind}"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="9"
                markerHeight="9"
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path class="arrow k-{kind}" d="M1,1.5 9,5 1,8.5z" />
              </marker>
            {/each}
          </defs>
          <g class="tree">
            {#each layout.tree as t (t.parent)}<path class="edge k-child" d={t.d} />{/each}
          </g>
          {#each layout.links as l (l.edge.id)}
            <path
              class="edge k-{l.edge.kind}"
              class:hot={hot.has(l.edge.id)}
              class:cool={hot.size > 0 && !hot.has(l.edge.id)}
              d={l.d}
              marker-end={ARROWS.includes(l.edge.kind) ? `url(#graph-arrow-${l.edge.kind})` : undefined}
            />
          {/each}
        </svg>
        {#each laidOut.nodes as node (node.id)}
          {@const rect = layout.nodes.get(node.id)}
          {#if rect}
            <GraphNode
              {node}
              {rect}
              lane={laneOf(node.bead.status)}
              statusName={statusName(node.bead.status)}
              epicName={node.ghost ? ghostEpic(node.id) : null}
              root={node.id === laidOut.root}
              centre={aroundBead !== null && node.id === laidOut.root}
              role={roles.has(node.id) ? roleLabel(roles.get(node.id)!, node.bead.status === "closed") : null}
              focused={node.id === graph.focus}
              linked={linked.get(node.id) ?? null}
              onpick={pick}
            />
          {/if}
        {/each}
      </div>
      {#if aroundBead && aroundBead.nodes.length === 1}
        <p class="alone">Nothing around this bead: no blockers, dependents, related beads, parent or children.</p>
      {/if}
    {:else}
      <p class="empty">Laying out…</p>
    {/if}

    <aside class="legend" class:is-closed={!legendOpen} aria-label="Legend">
      <button type="button" class="legend-toggle" aria-expanded={legendOpen} onclick={toggleLegend}>
        Legend
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 7.5 6 4.5l3 3" /></svg>
      </button>
      {#if legendOpen}
        {#each LEGEND as item (item.kind)}
          <div class="key" class:absent={!present.has(item.kind)}>
            <svg viewBox="0 0 34 10" aria-hidden="true">
              <path class="edge k-{item.kind}" d="M2,5H{ARROWS.includes(item.kind) ? 27 : 32}" />
              {#if ARROWS.includes(item.kind)}<path class="arrow k-{item.kind}" d="M25,1.5 32,5 25,8.5z" />{/if}
            </svg>
            {item.label}
          </div>
        {/each}
        {#if hasGhosts}
          <div class="key"><span class="swatch ghost"></span>Outside this epic</div>
        {/if}
        <div class="key"><span class="swatch closed">✓</span>Closed</div>
        <p class="hint">
          <span><kbd>h</kbd><kbd>j</kbd><kbd>k</kbd><kbd>l</kbd> move</span>
          <span><kbd>c</kbd> centre</span>
          <span><kbd>e</kbd> epic</span>
          <span><kbd>u</kbd> up</span>
          {#if hops !== null}<span><kbd>1</kbd><kbd>2</kbd> hops</span>{/if}
          <span><kbd>x</kbd> closed</span>
          <span><kbd>?</kbd> all keys</span>
        </p>
      {/if}
    </aside>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--text);
    animation: graph-in var(--dur-med) var(--ease-out);
  }
  @keyframes graph-in {
    from {
      opacity: 0;
      transform: scale(0.985);
    }
  }
  .bar {
    flex: none;
    height: 52px;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 0 16px 0 20px;
    background: var(--chrome-bg);
    color: var(--chrome-text);
    border-bottom: 1px solid var(--chrome-border);
  }
  /* Room for the traffic lights, as in TopBar.svelte; they hide in full screen. */
  :global(html.native:not(.fullscreen)) .bar {
    padding-left: 88px;
  }
  :global(html.native) .bar {
    -webkit-user-select: none;
    user-select: none;
  }
  .where {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }
  .where :global(.type-icon) {
    flex: none;
    margin-right: 0;
  }
  .title {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-weight: var(--strong-weight);
  }
  .id,
  .count {
    flex: none;
    color: var(--chrome-muted);
    font-size: 12px;
  }
  .id {
    font-family: var(--font-mono);
  }
  .count::before {
    content: "·";
    margin-right: 8px;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tool {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
    background: none;
    color: var(--chrome-muted);
    font-family: var(--font-label);
    font-size: 12px;
    font-weight: var(--label-weight);
    letter-spacing: var(--label-tracking);
    cursor: var(--pointer);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .tool:hover:not(:disabled) {
    border-color: var(--chrome-muted);
    color: var(--chrome-text);
  }
  .tool:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .tool:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }
  .tool svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .tool.icon {
    width: 30px;
    padding: 0;
    justify-content: center;
  }
  .hops {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .tool.is-on {
    border-color: var(--chrome-muted);
    color: var(--chrome-text);
  }
  .count.links {
    display: inline-flex;
    gap: 10px;
  }
  .alone {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    color: var(--text-subtle);
    font-size: 13px;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .pct {
    min-width: 44px;
    text-align: center;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--chrome-muted);
  }

  .canvas {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    background-color: var(--surface);
    background-image: radial-gradient(circle, var(--border) 1px, transparent 1.2px);
    background-size: 22px 22px;
  }
  .canvas.is-panning {
    cursor: grabbing;
  }
  .world {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
  }
  .world.animate {
    transition: transform var(--dur-med) var(--ease-out);
  }
  .lines {
    position: absolute;
    inset: 0;
    overflow: visible;
    pointer-events: none;
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    color: var(--text-subtle);
    font-size: 13px;
  }

  /* Edge styles, shared by the canvas and the legend. */
  .edge {
    fill: none;
    stroke-width: 1.6;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .k-child {
    stroke: var(--border-strong);
    stroke-width: 1.4;
  }
  .k-blocks {
    stroke: var(--rel-blocker);
    stroke-width: 1.9;
  }
  .k-related {
    stroke: var(--rel-related);
    stroke-dasharray: 6 4;
  }
  .k-discovered-from {
    stroke: var(--accent);
    stroke-dasharray: 0.1 4.5;
    stroke-linecap: round;
    stroke-width: 2.2;
  }
  .k-supersedes {
    stroke: var(--type-spike);
    stroke-dasharray: 9 3 2 3;
  }
  .arrow {
    stroke: none;
  }
  .arrow.k-blocks {
    fill: var(--rel-blocker);
  }
  .arrow.k-discovered-from {
    fill: var(--accent);
  }
  .arrow.k-supersedes {
    fill: var(--type-spike);
  }
  /* Link colours, shared by the edges and the beads they highlight. */
  .overlay {
    --link-blocks: var(--rel-blocker);
    --link-related: var(--rel-related);
    --link-discovered-from: var(--accent);
    --link-supersedes: var(--type-spike);
  }
  .edge.cool {
    opacity: 0.4;
  }
  .edge.hot {
    stroke-width: 2.4;
  }

  .legend {
    position: absolute;
    right: 16px;
    bottom: 16px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-width: 260px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    box-shadow: var(--shadow-raised);
    font-size: 11.5px;
    color: var(--text-muted);
    cursor: default;
  }
  .key {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .key.absent {
    opacity: 0.5;
  }
  .key svg {
    width: 34px;
    height: 10px;
    flex: none;
    overflow: visible;
  }
  .swatch {
    width: 34px;
    height: 12px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 3px;
    font-size: 9px;
    line-height: 1;
  }
  .swatch.ghost {
    border: 1px dashed var(--border-strong);
  }
  .swatch.closed {
    border: 1px solid var(--border);
    background: var(--surface-sunken);
    color: var(--lane-done, var(--text-subtle));
    font-weight: var(--strong-weight);
  }
  .legend.is-closed {
    padding-bottom: 8px;
  }
  .legend-toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin: -2px -4px 2px;
    padding: 2px 4px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    font-family: var(--font-label);
    font-size: 11px;
    font-weight: var(--label-weight);
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
    cursor: var(--pointer);
  }
  .legend-toggle:hover {
    color: var(--text);
  }
  .legend-toggle:focus-visible {
    outline: 2px solid var(--focus);
  }
  .legend-toggle svg {
    width: 12px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .is-closed .legend-toggle {
    margin-bottom: -2px;
  }
  .is-closed .legend-toggle svg {
    transform: rotate(180deg);
  }
  .hint {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 10px;
    margin: 4px 0 0;
    padding-top: 7px;
    border-top: 1px solid var(--border);
    color: var(--text-subtle);
    line-height: 1.9;
  }
  .hint span {
    white-space: nowrap;
  }
  .hint kbd {
    font-size: 10px;
    min-width: 14px;
    padding: 0 3px;
    margin-right: 1px;
  }
</style>
