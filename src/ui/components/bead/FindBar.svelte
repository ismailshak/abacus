<!--
  Find in the bead modal (Cmd+F on macOS, Ctrl+F elsewhere). Searches the text of the modal's main column:
  the title, every text section, comments and relations, but not its controls, section labels or the
  created / updated line. Matches are painted with the CSS Custom Highlight API (styles in bead.css), so the
  rendered markdown is never rewritten.

  Enter / Shift+Enter (or Cmd+G / Cmd+Shift+G) step through matches, wrapping at the ends; stepping onto a
  match in a folded section unfolds it. Esc closes the bar and clears the highlights; the modal stays open.
  The search re-runs whenever the modal's content changes, so switching beads or loading comments never
  leaves stale highlights. Collapsed comments with a match open themselves (Comments reads findHits).
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import {
    clampCurrent,
    findMatches,
    isSearchable,
    locate,
    splitCurrent,
    stepMatch,
    type Segment,
  } from "../../lib/find.ts";
  import { closeFind, findBar, openFind } from "../../lib/find.svelte.ts";
  import { MOD } from "../../lib/keys.ts";
  import { registerCommands } from "../../lib/keyboard.ts";
  import { isFolded, unfold } from "../../lib/section-folds.svelte.ts";
  import { ui } from "../../lib/ui.svelte.ts";

  interface Props {
    /** The modal's <dialog>; its `.body .main` column is searched and watched for changes. */
    dialog: HTMLDialogElement | undefined;
    /** Called when the bar closes, so the modal can take keyboard focus back. */
    onclose: () => void;
  }
  const { dialog, onclose }: Props = $props();

  let bar = $state<HTMLDivElement>();
  let input = $state<HTMLInputElement>();
  /** The live matches, in document order. Not reactive: findBar.total and findBar.current drive the view. */
  let ranges: Range[] = [];

  /** Text that is part of the modal's chrome, not the bead: never searched. */
  const SKIP = [
    ".top",
    ".section-index",
    ".stamps",
    ".text-section > header",
    ".adders",
    ".add",
    ".rm",
    ".status",
    ".sr-only",
    "[aria-hidden='true']",
    "textarea",
    "input",
    "select",
  ].join(", ");
  /** Elements whose text is a block of its own; a match never runs from one into the next. Inline ones (links, bead
   * references, which are buttons) join the text around them. */
  const BLOCKS = new Set([
    "P",
    "LI",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "PRE",
    "BLOCKQUOTE",
    "TD",
    "TH",
    "DT",
    "DD",
    "DIV",
    "SECTION",
  ]);

  const highlightable = typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";

  const mainColumn = (): HTMLElement | null => dialog?.querySelector<HTMLElement>(".body .main") ?? null;

  function blockOf(el: Element, root: Element): Element {
    let at: Element | null = el;
    while (at && at !== root && !BLOCKS.has(at.tagName)) at = at.parentElement;
    return at ?? root;
  }

  /** The searchable text under `root`, joined into one string, with each text node's place in it. */
  function collect(root: HTMLElement): { text: string; nodes: Text[]; segments: Segment[] } {
    const nodes: Text[] = [];
    const segments: Segment[] = [];
    let text = "";
    let lastBlock: Element | null = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const skip = n.parentElement?.closest(SKIP);
        return skip && root.contains(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const node = n as Text;
      if (node.data === "" || !node.parentElement) continue;
      const block = blockOf(node.parentElement, root);
      if (lastBlock !== null && block !== lastBlock) text += "\n";
      lastBlock = block;
      nodes.push(node);
      segments.push({ start: text.length, length: node.data.length });
      text += node.data;
    }
    return { text, nodes, segments };
  }

  function search(): Range[] {
    const root = mainColumn();
    if (!root || !findBar.open || !isSearchable(findBar.query)) return [];
    const { text, nodes, segments } = collect(root);
    const out: Range[] = [];
    for (const [s, e] of findMatches(text, findBar.query)) {
      const a = locate(segments, s, "start");
      const b = locate(segments, e, "end");
      const startNode = a && nodes[a.index];
      const endNode = b && nodes[b.index];
      if (!a || !b || !startNode || !endNode) continue;
      const r = document.createRange();
      r.setStart(startNode, a.offset);
      r.setEnd(endNode, b.offset);
      out.push(r);
    }
    return out;
  }

  /**
   * The two registered highlights, made once and then changed in place. WebKit repaints the ranges a Highlight
   * gains or loses, but not those of a Highlight replaced in the registry, so swapping in new ones each time
   * left earlier keystrokes' matches painted.
   */
  let marks: { all: Highlight; current: Highlight } | null = null;

  function paint(): void {
    if (!highlightable) return;
    if (!marks) {
      marks = { all: new Highlight(), current: new Highlight() };
      marks.current.priority = 1;
      CSS.highlights.set("find-match", marks.all);
      CSS.highlights.set("find-current", marks.current);
    }
    const split = splitCurrent(ranges, findBar.current);
    marks.all.clear();
    marks.current.clear();
    for (const r of split.rest) marks.all.add(r);
    for (const r of split.current) marks.current.add(r);
  }

  function unpaint(): void {
    marks?.all.clear();
    marks?.current.clear();
  }

  function unregister(): void {
    unpaint();
    if (!marks) return;
    CSS.highlights.delete("find-match");
    CSS.highlights.delete("find-current");
    marks = null;
  }

  /** Run the search again. `restart` goes back to the first match and brings it into view; otherwise the current one stays put. */
  function refresh(restart: boolean): void {
    ranges = search();
    findBar.total = ranges.length;
    findBar.current = clampCurrent(restart, findBar.current, ranges.length);
    paint();
    if (restart) void reveal();
  }

  /** The nearest ancestor that scrolls: the main column, or the whole detail on a narrow screen. */
  function scroller(from: Element | null): HTMLElement | null {
    for (let el = from; el; el = el.parentElement) {
      if (
        el instanceof HTMLElement &&
        el.scrollHeight > el.clientHeight &&
        /auto|scroll/.test(getComputedStyle(el).overflowY)
      )
        return el;
    }
    return null;
  }

  /** Unfold the current match's section if it is folded, then scroll the match to the middle unless it is comfortably in view. */
  async function reveal(): Promise<void> {
    const r = ranges[findBar.current];
    if (!r) return;
    const section = r.startContainer.parentElement?.closest<HTMLElement>("[data-section]")?.dataset["section"];
    if (section && isFolded(section)) {
      unfold(section);
      await tick();
    }
    const box = scroller(r.startContainer.parentElement);
    if (!box) return;
    const at = r.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    // The sticky section index covers the top of the column, so the band starts well below it.
    if (at.top >= view.top + view.height * 0.2 && at.bottom <= view.bottom - 24) return;
    box.scrollBy({ top: at.top + at.height / 2 - (view.top + view.height / 2), behavior: "instant" });
  }

  function step(dir: 1 | -1): void {
    if (findBar.total === 0) return;
    findBar.current = stepMatch(findBar.current, findBar.total, dir);
    paint();
    void reveal();
  }

  function close(): void {
    closeFind();
    onclose();
  }

  function onkeydown(e: KeyboardEvent): void {
    const mod = MOD === "M-" ? e.metaKey : e.ctrlKey;
    if (e.key === "Escape") close();
    else if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
    else if (mod && e.key.toLowerCase() === "g") step(e.shiftKey ? -1 : 1);
    else if (mod && e.key.toLowerCase() === "f") input?.select();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // Search again, from the first match, when the query changes, the bar opens or another bead is shown.
  $effect(() => {
    void findBar.query;
    void ui.openId;
    const open = findBar.open;
    untrack(() => {
      if (open) refresh(true);
      else {
        ranges = [];
        findBar.total = 0;
        unpaint();
      }
    });
  });

  // Keep the matches in step with the content (an edit saved, comments loaded, a comment expanded).
  $effect(() => {
    if (!findBar.open || !dialog) return;
    let queued = false;
    const observer = new MutationObserver((records) => {
      if (queued || records.every((r) => bar?.contains(r.target))) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (findBar.open) refresh(false);
      });
    });
    observer.observe(dialog, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  });

  $effect(() => {
    void findBar.focusSeq;
    if (!findBar.open || !input) return;
    input.focus();
    input.select();
  });

  onMount(() =>
    registerCommands({
      "find.open": () => {
        if (ui.openId === null || !mainColumn()) return false;
        openFind();
      },
      "find.next": (e) => {
        if (!findBar.open) return false;
        step(e?.shiftKey ? -1 : 1);
      },
      "find.prev": () => {
        if (!findBar.open) return false;
        step(-1);
      },
    }),
  );
  onMount(() => unregister);
</script>

{#if findBar.open}
  <div class="find" bind:this={bar} role="search">
    <input
      bind:this={input}
      bind:value={findBar.query}
      type="text"
      placeholder="Find in this bead"
      aria-label="Find in this bead"
      spellcheck="false"
      autocomplete="off"
      {onkeydown}
    />
    <span class="count" aria-live="polite">
      {#if !isSearchable(findBar.query)}{:else if findBar.total === 0}No matches{:else}{findBar.current + 1} / {findBar.total}{/if}
    </span>
    <button
      type="button"
      class="icon"
      aria-label="Previous match"
      disabled={findBar.total === 0}
      onclick={() => step(-1)}
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
        ><path d="M4 10l4-4 4 4" /></svg
      >
    </button>
    <button type="button" class="icon" aria-label="Next match" disabled={findBar.total === 0} onclick={() => step(1)}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
        ><path d="M4 6l4 4 4-4" /></svg
      >
    </button>
    <button type="button" class="icon" aria-label="Close find" onclick={close}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
        ><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg
      >
    </button>
  </div>
{/if}

<style>
  /* Floats over the top right of the main column, clear of the 300px details panel. */
  .find {
    position: absolute;
    top: 10px;
    right: calc(300px + 16px);
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    box-shadow: var(--shadow-overlay);
  }
  @media (max-width: 760px) {
    .find {
      right: 12px;
    }
  }
  input {
    width: 220px;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text);
    font-size: 13px;
  }
  input:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 0;
    border-color: transparent;
  }
  .count {
    min-width: 72px;
    padding: 0 4px;
    color: var(--text-subtle);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
  }
  .icon {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-muted);
    cursor: var(--pointer);
  }
  .icon:hover:not(:disabled) {
    background: var(--surface-sunken);
    color: var(--text);
  }
  .icon:disabled {
    opacity: 0.4;
    cursor: default;
  }
  svg {
    width: 14px;
    height: 14px;
  }
</style>
