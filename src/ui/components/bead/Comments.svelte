<!--
  A bead's comments, read-only, oldest first. Fetched from the server (the graph only holds the count) when
  mounted and again whenever the bead or its comment count changes. Renders nothing for a bead with none.
  Bead references inside a comment are caught by the modal's `data-open` click handler. A collapsed comment
  holding a find match (FindBar.svelte) shows itself while the find bar is open.
-->
<script lang="ts">
  import type { Bead, BeadComment } from "../../../shared/types.ts";
  import { commentPreview } from "../../lib/comment-preview.ts";
  import { fetchComments } from "../../lib/comments.ts";
  import { findHits } from "../../lib/find.svelte.ts";
  import { renderMarkdown } from "../../lib/markdown.ts";
  import { linkTooltips } from "../../lib/tooltip.svelte.ts";
  import { isFolded } from "../../lib/section-folds.svelte.ts";
  import SectionFold from "./SectionFold.svelte";

  interface Props {
    bead: Bead;
    /** Bead ids that exist, so references in the text become links. */
    isBead: (id: string) => boolean;
  }

  const { bead, isBead }: Props = $props();

  let comments = $state.raw<BeadComment[]>([]);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let attempt = $state(0);

  /** Ids of the collapsed comments; per modal session, never persisted. */
  let collapsed = $state<Record<string, boolean>>({});
  const allCollapsed = $derived(comments.length > 0 && comments.every((c) => collapsed[c.id]));

  function toggle(id: string): void {
    collapsed[id] = !collapsed[id];
  }
  function setAll(value: boolean): void {
    const next: Record<string, boolean> = {};
    for (const c of comments) next[c.id] = value;
    collapsed = next;
  }
  function initial(author: string): string {
    return (author.trim().charAt(0) || "?").toUpperCase();
  }

  function fmt(iso: string): string {
    return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }

  $effect(() => {
    const id = bead.id;
    void bead.comment_count;
    void attempt;
    const ctl = new AbortController();
    loading = true;
    error = null;
    fetchComments(id, ctl.signal)
      .then((list) => {
        if (ctl.signal.aborted) return;
        comments = list;
        loading = false;
      })
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        error = e instanceof Error ? e.message : String(e);
        loading = false;
      });
    return () => {
      ctl.abort();
    };
  });
</script>

{#if bead.comment_count > 0 || comments.length > 0}
  <section class="text-section comments" class:folded={isFolded("comments")} data-section="comments">
    <header>
      <h3 class="label"><SectionFold section="comments" label="Comments" /></h3>
      <span class="count">{loading && comments.length === 0 ? bead.comment_count : comments.length}</span>
      {#if comments.length > 1}
        <button type="button" class="toggle-all" onclick={() => setAll(!allCollapsed)}>
          {allCollapsed ? "Expand all" : "Collapse all"}
        </button>
      {/if}
    </header>
    {#if error}
      <p class="status">
        Could not load comments: {error}
        <button type="button" class="retry" onclick={() => attempt++}>Retry</button>
      </p>
    {:else if loading && comments.length === 0}
      <p class="status">Loading comments…</p>
    {/if}
    <ol class="comment-list">
      {#each comments as c (c.id)}
        {@const author = c.author || "unknown"}
        {@const isCollapsed = !!collapsed[c.id] && !findHits(c.text)}
        <li class="comment">
          <span class="avatar" aria-hidden="true">{initial(author)}</span>
          <div class="bubble" class:collapsed={isCollapsed}>
            <button type="button" class="head" aria-expanded={!isCollapsed} onclick={() => toggle(c.id)}>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
                ><path d="M4 6l4 4 4-4" /></svg
              >
              <span class="author">{author}</span>
              <time datetime={c.created_at} title={c.created_at}>{fmt(c.created_at)}</time>
              {#if isCollapsed}<span class="preview">{commentPreview(c.text)}</span>{/if}
            </button>
            {#if !isCollapsed}
              <div class="prose" use:linkTooltips>
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                {@html renderMarkdown(c.text, { isBead })}
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  .status {
    margin: 0;
    font-size: 12px;
    color: var(--text-subtle);
  }
  .retry,
  .toggle-all {
    font: inherit;
    color: var(--text-muted);
    background: none;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    cursor: var(--pointer);
  }
  .retry {
    margin-left: 6px;
  }
  .toggle-all {
    padding: 0 8px;
    font-size: 12px;
    line-height: 20px;
  }
  .toggle-all:hover {
    color: var(--text);
    background: var(--surface-sunken);
  }
  .comment-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .comment {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    column-gap: 12px;
    align-items: start;
  }
  .avatar {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin-top: 6px;
    border: 1px solid var(--border-strong);
    border-radius: 50%;
    background: var(--surface-sunken);
    color: var(--text-muted);
    font-size: 12px;
    font-weight: var(--strong-weight);
    line-height: 1;
  }
  .bubble {
    position: relative;
    min-width: 0;
    width: 100%;
    box-sizing: border-box;
    padding: 4px 14px 12px;
    background: var(--surface-sunken);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
  }
  .bubble.collapsed {
    padding-bottom: 4px;
  }
  /* The notch pointing at the avatar. */
  .bubble::before {
    content: "";
    position: absolute;
    top: 13px;
    left: -6px;
    width: 10px;
    height: 10px;
    background: var(--surface-sunken);
    border-left: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    transform: rotate(45deg);
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    padding: 6px 0;
    border: 0;
    background: none;
    font: inherit;
    font-size: 12px;
    color: var(--text-subtle);
    text-align: left;
    cursor: var(--pointer);
  }
  .head svg {
    flex: none;
    width: 14px;
    height: 14px;
    transition:
      transform var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .head:hover svg {
    color: var(--text);
  }
  .head[aria-expanded="false"] svg {
    transform: rotate(-90deg);
  }
  .author {
    flex: none;
    font-weight: var(--strong-weight);
    color: var(--text);
  }
  .head time {
    flex: none;
  }
  .preview {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
  }
  .prose {
    width: 100%;
    margin-top: 2px;
  }
</style>
