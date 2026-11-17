<!--
  The connector lines of the dependency peek (hold r), drawn over the lanes: from each blocker to the
  anchor, from the anchor to each card waiting on it (arrowheads), dashed for related. It also works
  out which relatives are scrolled out of view in their lane, for the lane-header pills.

  The svg is fixed over the board's visible box, never inside its scroll area, so showing it cannot add
  overflow (a scrollbar) or move anything; it clips what falls outside. The lanes scroll on their own,
  so each end is clamped
  to the part of its card that shows in its lane; a card scrolled out of view gets no line, only a pill.
  Positions are measured from the DOM, so they are redone (once per frame) on any scroll, on resize,
  and when the anchor or the marks change.
-->
<script lang="ts">
  import type { PeekRole } from "../lib/peek.ts";
  import { PEEK_ROLES } from "../lib/peek.ts";

  export interface Pill {
    role: PeekRole;
    count: number;
    arrows: string;
    /** The element id of the first relative out of view. */
    target: string;
  }

  interface Props {
    boardEl: HTMLElement;
    /** The anchor card's id. */
    anchor: string;
    /** The elements to join to the anchor, by element id (a card, or the head of a folded group). */
    ends: { id: string; role: PeekRole }[];
    /** Out-of-view relatives per lane key. */
    pills: Record<string, Pill>;
  }

  let { boardEl, anchor, ends, pills = $bindable() }: Props = $props();

  interface Path {
    key: string;
    role: PeekRole;
    d: string;
  }

  let paths = $state<Path[]>([]);
  /** The board's visible box (inside its borders), in viewport coordinates. */
  let frame = $state({ left: 0, top: 0, width: 0, height: 0 });
  let raf = 0;

  const find = (id: string): HTMLElement | null =>
    boardEl.querySelector<HTMLElement>(`.lanes [data-id="${CSS.escape(id)}"]`);

  type Seen = { off: "up" | "down" } | { off?: undefined; left: number; right: number; mid: number };

  function measure(): void {
    raf = 0;
    const box = boardEl.getBoundingClientRect();
    // Frame coordinates: the svg covers the board's client box.
    const ox = box.left + boardEl.clientLeft;
    const oy = box.top + boardEl.clientTop;
    frame = { left: ox, top: oy, width: boardEl.clientWidth, height: boardEl.clientHeight };
    const seen = (el: HTMLElement): Seen => {
      const r = el.getBoundingClientRect();
      const body = el.closest(".lane-body")?.getBoundingClientRect() ?? box;
      const top = Math.max(r.top, body.top);
      const bottom = Math.min(r.bottom, body.bottom);
      if (bottom - top < 8) return { off: r.bottom <= body.top ? "up" : "down" };
      return { left: r.left - ox, right: r.right - ox, mid: (top + bottom) / 2 - oy };
    };

    const found = ends.flatMap((e) => {
      const el = find(e.id);
      return el ? [{ ...e, el, at: seen(el) }] : [];
    });

    const next: Record<string, Pill> = {};
    const byLane: Record<string, typeof found> = {};
    for (const f of found) {
      if (!f.at.off) continue;
      const lane = f.el.closest<HTMLElement>("[data-lane]")?.dataset["lane"];
      if (lane === undefined) continue;
      byLane[lane] = [...(byLane[lane] ?? []), f];
    }
    for (const [lane, list] of Object.entries(byLane)) {
      const role = PEEK_ROLES.find((r) => list.some((f) => f.role === r)) ?? "related";
      const arrows = (["up", "down"] as const)
        .filter((d) => list.some((f) => f.at.off === d))
        .map((d) => (d === "up" ? "↑" : "↓"))
        .join("");
      next[lane] = { role, count: list.length, arrows, target: list[0]?.id ?? "" };
    }
    pills = next;

    const anchorEl = find(anchor);
    const a = anchorEl ? seen(anchorEl) : null;
    if (!anchorEl || !a || a.off) {
      paths = [];
      return;
    }
    const aLane = anchorEl.closest("[data-lane]");
    const out: Path[] = [];
    for (const f of found) {
      const t = f.at;
      if (t.off) continue;
      let s: [number, number];
      let e: [number, number];
      let d: string;
      if (f.el.closest("[data-lane]") === aLane) {
        // Same lane: a bracket bowing out past the right edges.
        s = [a.right, a.mid];
        e = [t.right, t.mid];
        if (f.role === "blocker") [s, e] = [e, s];
        const bow = 16 + Math.min(34, Math.abs(e[1] - s[1]) / 6);
        d = `M${s[0]},${s[1]} C${s[0] + bow},${s[1]} ${e[0] + bow},${e[1]} ${e[0] + 3},${e[1]}`;
      } else {
        const right = t.left >= a.right;
        s = [right ? a.right : a.left, a.mid];
        e = [right ? t.left : t.right, t.mid];
        if (f.role === "blocker") [s, e] = [e, s];
        const dx = (e[0] - s[0]) / 2;
        d = `M${s[0]},${s[1]} C${s[0] + dx},${s[1]} ${e[0] - dx},${e[1]} ${e[0] - Math.sign(dx) * 3},${e[1]}`;
      }
      out.push({ key: f.id, role: f.role, d });
    }
    paths = out;
  }

  function schedule(): void {
    if (raf === 0) raf = requestAnimationFrame(measure);
  }

  // Scrolling any lane (scroll does not bubble, so capture), resizing, and the layout settling
  // after the board's own motion.
  $effect(() => {
    boardEl.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      boardEl.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(raf);
      raf = 0;
    };
  });

  $effect(() => {
    void [anchor, ends];
    schedule();
    const settle = setTimeout(schedule, 260);
    return () => clearTimeout(settle);
  });
</script>

<svg
  class="peek-lines"
  width={frame.width}
  height={frame.height}
  style:left="{frame.left}px"
  style:top="{frame.top}px"
  aria-hidden="true"
>
  <defs>
    {#each ["blocker", "blocked"] as role (role)}
      <marker
        id="peek-arrow-{role}"
        viewBox="0 0 10 10"
        refX="7"
        refY="5"
        markerWidth="5"
        markerHeight="5"
        orient="auto-start-reverse"
      >
        <path class="arrow-{role}" d="M0,0 L10,5 L0,10 z" />
      </marker>
    {/each}
  </defs>
  {#each paths as p (p.key)}
    <path class="l-{p.role}" d={p.d} marker-end={p.role === "related" ? undefined : `url(#peek-arrow-${p.role})`} />
  {/each}
</svg>

<style>
  .peek-lines {
    position: fixed;
    z-index: 5;
    overflow: hidden;
    pointer-events: none;
  }
  path {
    fill: none;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  .l-blocker {
    stroke: var(--rel-blocker);
  }
  .l-blocked {
    stroke: var(--rel-blocked);
  }
  .l-related {
    stroke: var(--rel-related);
    stroke-dasharray: 4 4;
  }
  marker path {
    stroke: none;
  }
  .arrow-blocker {
    fill: var(--rel-blocker);
  }
  .arrow-blocked {
    fill: var(--rel-blocked);
  }
</style>
