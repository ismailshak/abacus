<!--
  One bead in the dependency graph, drawn like a small board card: a status stripe in its lane's
  colour, type icon and title, then id and status. Closed beads say so (a check and "Closed"),
  not only by fading; ghosts (outside the graph's epic) are dashed and name the epic they are in.
  Around a bead, its neighbours carry their role ("Blocks this", "Waiting on this", "Related")
  and the bead itself (`centre`) stands out.
  A button with `data-id`, so Enter and Space reach the graph's keys rather than clicking it.
-->
<script lang="ts">
  import type { EdgeKind, GraphNode } from "../../lib/graph/model.ts";
  import type { Rect } from "../../lib/graph/layout.ts";
  import TypeIcon from "../TypeIcon.svelte";

  interface Props {
    node: GraphNode;
    rect: Rect;
    /** Lane key for the status colour (--lane-<key>), or null for a status no lane shows. */
    lane: string | null;
    statusName: string;
    /** For ghosts: the epic the bead belongs to. */
    epicName: string | null;
    root: boolean;
    /** The bead a bead-scope graph is around. */
    centre?: boolean;
    /** Around a bead: how this neighbour relates to it. */
    role?: string | null;
    focused: boolean;
    /** The kind of link joining this bead to the focused one, for a highlight in that link's colour. */
    linked?: EdgeKind | null;
    onpick: (id: string) => void;
  }

  const {
    node,
    rect,
    lane,
    statusName,
    epicName,
    root,
    centre = false,
    role = null,
    focused,
    linked = null,
    onpick,
  }: Props = $props();
  const closed = $derived(node.bead.status === "closed");
</script>

<button
  type="button"
  class="node"
  class:is-ghost={node.ghost}
  class:is-closed={closed}
  class:is-root={root}
  class:is-centre={centre}
  class:is-focused={focused}
  class:is-linked={linked !== null}
  style:--link={linked ? `var(--link-${linked})` : undefined}
  data-id={node.id}
  data-ctx="graph-node"
  tabindex={focused ? 0 : -1}
  style:left="{rect.x}px"
  style:top="{rect.y}px"
  style:width="{rect.w}px"
  style:height="{rect.h}px"
  style:--status={lane ? `var(--lane-${lane})` : "var(--text-subtle)"}
  aria-label="{node.id}: {node.bead.title}, {statusName}{node.ghost ? ', outside this graph' : ''}{role
    ? `, ${role}`
    : ''}"
  onclick={() => onpick(node.id)}
>
  <span class="title"><TypeIcon type={node.bead.issue_type} /><span class="text">{node.bead.title}</span></span>
  <span class="meta">
    <span class="id">{node.id}</span>
    {#if closed}
      <span class="closed"
        ><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3 5 8.6l4.5-5" /></svg>Closed</span
      >
    {:else}
      <span class="status">{statusName}</span>
    {/if}
    {#if node.ghost && epicName}<span class="epic">in {epicName}</span>{/if}
    {#if role}<span class="role">{role}</span>{/if}
  </span>
</button>

<style>
  .node {
    position: absolute;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    padding: 0 10px 0 13px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    background: var(--surface-raised);
    box-shadow: var(--shadow-raised);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: var(--pointer);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  /* The status stripe, as on a card's lane colour. */
  .node::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: var(--status);
  }
  .node:hover {
    border-color: var(--card-hover-border);
  }
  .node:focus {
    outline: none;
  }
  .node.is-focused {
    border-color: var(--focus);
    box-shadow:
      0 0 0 1px var(--focus),
      0 0 0 4px color-mix(in srgb, var(--focus) 22%, transparent);
  }
  /* A bead at the other end of the focused bead's links, in that link's colour. */
  .node.is-linked:not(.is-focused) {
    border-color: var(--link);
    box-shadow:
      var(--shadow-raised),
      0 0 0 1px color-mix(in srgb, var(--link) 70%, transparent),
      0 0 10px 2px color-mix(in srgb, var(--link) 28%, transparent);
  }
  .node.is-root {
    border-color: var(--border-strong);
    border-width: 1.5px;
  }
  .node.is-root.is-focused {
    border-color: var(--focus);
  }
  .title {
    display: flex;
    align-items: center;
    min-width: 0;
    font-size: 12.5px;
    font-weight: var(--title-weight);
    line-height: 1.25;
  }
  /* The bead a neighbourhood is around: a heavier frame in the focus colour's family. */
  .node.is-centre {
    border-width: 2px;
    border-color: color-mix(in srgb, var(--focus) 55%, var(--border-strong));
    box-shadow:
      var(--shadow-raised),
      0 0 0 5px color-mix(in srgb, var(--focus) 12%, transparent);
  }
  .is-root .title {
    font-weight: var(--strong-weight);
  }
  .text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .title :global(.type-icon) {
    flex: none;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 11px;
    color: var(--text-subtle);
    white-space: nowrap;
  }
  .id {
    font-family: var(--font-mono);
    font-size: 10.5px;
  }
  .status,
  .closed {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .status::before {
    content: "";
    width: 6px;
    height: 6px;
    border-radius: var(--radius-dot);
    background: var(--status);
  }
  .closed {
    color: var(--lane-done, var(--text-subtle));
    font-weight: var(--strong-weight);
  }
  .closed svg {
    width: 11px;
    height: 11px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .role {
    margin-left: auto;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-muted);
    font-weight: var(--strong-weight);
  }
  .epic {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .is-closed .text {
    color: var(--text-muted);
  }
  .is-closed {
    background: var(--surface-sunken);
  }
  .is-ghost {
    border-style: dashed;
    border-color: var(--border-strong);
    /* The canvas colour, not transparent, so lines passing behind stay hidden. */
    background: var(--surface);
    box-shadow: none;
    opacity: 0.78;
  }
  .is-ghost:hover,
  .is-ghost.is-focused {
    opacity: 1;
  }
</style>
