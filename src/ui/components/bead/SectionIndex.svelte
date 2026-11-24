<!--
  The bead modal's section index, sticky at the top of the main column while it scrolls. It lists every
  child of the column with a data-section, in page order, so comments and relations join it wherever
  they are placed; the label is the section's <h3> and the badge its header's .count. The section being
  read is highlighted. Clicking an entry (or [ and ]) scrolls to that section, unfolding it.
  Hidden with fewer than two sections; the keys still work.
-->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { registerCommands } from "../../lib/keyboard.ts";
  import { currentSection, READ_GAP, stepSection, tailSpace } from "../../lib/section-nav.ts";
  import { isFolded, sectionFolds, unfold } from "../../lib/section-folds.svelte.ts";

  interface Props {
    /** The main column whose [data-section] children are listed. */
    root: HTMLElement | undefined;
  }
  const { root }: Props = $props();

  interface Entry {
    id: string;
    label: string;
    count: string;
  }

  let entries = $state.raw<Entry[]>([]);
  let current = $state(0);
  let nav = $state<HTMLElement>();
  /** The section the last jump went to, held (highlighted, and the origin of [ and ]) until the user scrolls by hand. */
  let pinned: number | null = null;

  const sectionEls = (): HTMLElement[] =>
    root ? [...root.querySelectorAll<HTMLElement>(":scope > [data-section]")] : [];

  function readEntries(): Entry[] {
    return sectionEls().map((el) => {
      const id = el.dataset["section"] ?? "";
      return {
        id,
        label: el.querySelector(":scope > header h3")?.textContent?.trim() || id,
        count: el.querySelector(":scope > header .count")?.textContent?.trim() ?? "",
      };
    });
  }

  /** The element that actually scrolls: the main column, or the whole detail on a narrow screen. */
  function scroller(): HTMLElement | undefined {
    for (let n: HTMLElement | null = root ?? null; n; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return root;
  }

  function measure() {
    const els = sectionEls();
    const sc = scroller();
    const top = sc?.getBoundingClientRect().top ?? 0;
    // The index only sticks in the wide layout; once it has scrolled away the column's top is the line.
    const line = Math.max(nav?.getBoundingClientRect().bottom ?? top, top) + READ_GAP;
    const atEnd =
      !!sc && sc.scrollHeight > sc.clientHeight + 1 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
    const bottom = sc?.getBoundingClientRect().bottom ?? Infinity;
    return { els, sc, line, atEnd, bottom, tops: els.map((e) => e.getBoundingClientRect().top) };
  }

  /** Pad the column's end so the last section can reach the reading line, however short it is. */
  function reserveTail(): void {
    const m = measure();
    const last = m.els.at(-1);
    const end = root?.lastElementChild;
    if (!root || !last || !end || !m.sc) return;
    // While stuck, the line sits one index height plus the gap under the column's top.
    const avail = m.sc.clientHeight - ((nav?.offsetHeight ?? 0) + READ_GAP);
    const tail = end.getBoundingClientRect().bottom - last.getBoundingClientRect().top;
    root.style.setProperty("--tail-space", `${tailSpace(avail, tail)}px`);
  }

  function track(): void {
    if (pinned !== null) return;
    const m = measure();
    current = currentSection(m.tops, m.line, m.atEnd, m.bottom);
  }

  function update(): void {
    const next = readEntries();
    if (JSON.stringify(next) !== JSON.stringify(entries)) entries = next;
    reserveTail();
    track();
  }

  let frame = 0;
  let relist = false;
  /** Once per frame: re-read the entries after the column's content changed, else just follow the scroll. */
  function schedule(full = true): void {
    relist ||= full;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (relist) update();
      else {
        reserveTail();
        track();
      }
      relist = false;
    });
  }

  function onScroll(): void {
    schedule(false);
  }

  /** The user scrolling by hand (not the jump's own smooth scroll) releases the pinned section. */
  const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ", "g", "G"]);
  function release(e: Event): void {
    if (e instanceof KeyboardEvent && !SCROLL_KEYS.has(e.key)) return;
    if (pinned === null) return;
    pinned = null;
    schedule(false);
  }

  function jump(i: number): boolean {
    const m = measure();
    const el = m.els[i];
    const top = m.tops[i];
    if (!el || top === undefined || !m.sc) return false;
    const id = el.dataset["section"];
    if (id) unfold(id);
    pinned = i;
    current = i;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    m.sc.scrollBy({ top: top - m.line, behavior: smooth ? "smooth" : "instant" });
    return true;
  }

  function step(dir: 1 | -1): boolean {
    const m = measure();
    const i = stepSection(m.tops, m.line, dir, pinned);
    return i >= 0 && jump(i);
  }

  $effect(() => {
    if (!root) return;
    untrack(update);
    const mo = new MutationObserver(() => schedule());
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    const ro = new ResizeObserver(() => schedule());
    ro.observe(root);
    // Scroll events do not bubble; capturing on the document catches the column and, when narrow, the detail.
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const t of inputs) document.addEventListener(t, release, { capture: true, passive: true });
    return () => {
      mo.disconnect();
      ro.disconnect();
      document.removeEventListener("scroll", onScroll, { capture: true });
      for (const t of inputs) document.removeEventListener(t, release, { capture: true });
      cancelAnimationFrame(frame);
      frame = 0;
    };
  });

  // A fold moves every section below it.
  $effect(() => {
    void JSON.stringify(sectionFolds);
    schedule(false);
  });

  onMount(() =>
    registerCommands({
      "modal.nextSection": () => step(1),
      "modal.prevSection": () => step(-1),
    }),
  );
</script>

{#if entries.length > 1}
  <nav class="section-index" aria-label="Sections" bind:this={nav}>
    {#each entries as e, i (e.id)}
      <button
        type="button"
        class="entry"
        class:on={i === current}
        aria-current={i === current ? "location" : undefined}
        onclick={() => jump(i)}
      >
        {#if isFolded(e.id)}<svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg
          ><span class="sr-only">(folded)</span>{/if}{e.label}{#if e.count}<span class="count">{e.count}</span>{/if}
      </button>
    {/each}
  </nav>
{/if}

<style>
  .section-index {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    gap: 22px;
    /* The gap above matches the column's top padding, so the cover below fills it once stuck without reaching the title at rest. */
    margin: var(--main-pad-top) calc(-1 * var(--main-pad-x)) 0;
    padding: 0 var(--main-pad-x);
    border-bottom: 1px solid var(--border);
    background: var(--surface-overlay);
    /* Opaque all the way up: nothing scrolling past shows above or around the bar. */
    box-shadow: 0 calc(-1 * var(--main-pad-top)) 0 var(--surface-overlay);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .entry {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
    height: 36px;
    padding: 0;
    border: 0;
    /* The active entry's underline sits on the index's bottom rule, like a tab. */
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    background: none;
    color: var(--text-subtle);
    font-family: var(--font-label);
    font-size: 12.5px;
    font-weight: var(--label-weight);
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
    white-space: nowrap;
    cursor: var(--pointer);
    transition:
      color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .entry:hover {
    color: var(--text-muted);
  }
  .entry.on {
    color: var(--text);
    border-bottom-color: var(--accent-line);
  }
  .entry:focus-visible {
    outline-offset: -2px;
  }
  svg {
    width: 12px;
    height: 12px;
  }
  .count {
    font-weight: normal;
    color: var(--text-subtle);
    font-variant-numeric: tabular-nums;
  }
</style>
