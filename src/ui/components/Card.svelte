<!--
  One bead on the board: title (with an external-ref icon at its end when the bead has one, then one
  icon per configured metadata link source, e.g. PRs, with a count when it holds several), then a
  meta row of priority, blocked marker, bucket tag, epic tag, other assignee and due date. Colours, fonts and radii come only from var(--token).
  While a search is active the matched terms are marked in the title, and a card that matches
  only in its body gets one more line: the field and an excerpt around the hit.
  The board delegates pointer, click and focus handling by `data-id`; the card handles only
  clicks on its bucket and epic tags, which add that bucket or epic to the board's filter (⌥ excludes
  it, ⌘ keeps only it; the board ignores clicks on buttons, so they never open the card).
-->
<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { bucketsOf } from "../../shared/graph.ts";
  import { waitingPeople, waitingPrefixIn } from "../../shared/waiting.ts";
  import type { Bead } from "../../shared/types.ts";
  import { bucketTag, epicColorKey, epicOf, firstName, shortTitle } from "../lib/bead-info.ts";
  import { blockersOf, isDeferred } from "../lib/board.ts";
  import { metaTags } from "../lib/card-meta.ts";
  import { getApp } from "../lib/context.ts";
  import { showsLogicalRing } from "../lib/focus-ring.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import { dueInfo } from "../lib/dates.ts";
  import { epicStyle } from "../lib/epic.svelte.ts";
  import { openExternal } from "../lib/external.ts";
  import { externalRefMarker } from "../lib/external-ref.ts";
  import { cardLinkMarkers, cardLinkTip } from "../lib/card-links.ts";
  import { toggleLinkMenu } from "../lib/link-menu.svelte.ts";
  import { highlight, parseTerms, pick, pickFromModifiers, snippetFor } from "../lib/filter.ts";
  import type { GroupInfo } from "../lib/folds.ts";
  import { filters } from "../lib/filters.svelte.ts";
  import { showTypeOnCard } from "../lib/type-icons.ts";
  import Shortcut from "./Shortcut.svelte";
  import TypeIcon from "./TypeIcon.svelte";

  interface Props {
    bead: Bead;
    /** ms since epoch (ticks once a minute). */
    now: number;
    /** 0 for the board's one tabbable card (roving tabindex), else -1. */
    tabindex?: number;
    /** The card is being dragged (this is the copy left in the lane). */
    dragging?: boolean;
    /** The floating copy under the pointer while dragging. */
    ghost?: boolean;
    /** Nested under its parent (or the parent's header): indented, and no epic tag since the parent implies it. */
    sub?: boolean;
    /** This card heads a subtask group in its lane: shows the fold chevron. The board folds it by `data-fold`. */
    fold?: (GroupInfo & { group: string }) | null;
  }

  const { bead, now, tabindex = -1, dragging = false, ghost = false, sub = false, fold = null }: Props = $props();
  const { store, config } = getApp();
  /** The tag tooltips' modifier clicks (pickFromModifiers), for screen readers; tagTip draws them as caps. */
  const TAG_HINT = ". Option-click to exclude, Command-click for only.";

  /** The modal is open: DOM focus is in it, so the ring follows the logical focus instead. */
  const ringed = $derived(!ghost && showsLogicalRing(bead.id, ui));

  const epic = $derived(config.board.showEpicTags && !sub ? epicOf(bead, store.index.byId) : null);
  const epicName = $derived(epic ? shortTitle(epic.title) : "");
  const blocked = $derived(blockersOf(bead, store.index.byId));
  const deferred = $derived(isDeferred(bead, now));
  const done = $derived(bead.status === "closed");
  const bucket = $derived(config.board.showBuckets ? bucketTag(bead, config) : null);
  const bucketTipText = $derived(
    bucket
      ? `Filter by bucket: ${bucket.name}${bucket.extra > 0 ? ` (also ${bucket.all.slice(1).join(", ")})` : ""}`
      : "",
  );
  /** The raw label of the bucket the tag shows (the first one). */
  const bucketKey = $derived(bucket ? (bucketsOf(bead, config.buckets)[0] ?? null) : null);
  /** Set when the bead is tied to an outside system; the config's links only word it and give it a URL. */
  const extRef = $derived(config.board.showExternalRefs ? externalRefMarker(bead, config.links) : null);
  /** The marker is only an icon, so the tooltip carries its label as well as the raw ref. */
  const extTip = $derived(
    extRef === null ? "" : extRef.url ? `Open ${extRef.label} (${extRef.raw})` : `External ref: ${extRef.raw}`,
  );
  /** Link sources the config marks on cards (rules with `card`), each with its resolved links. */
  const linkMarkers = $derived(cardLinkMarkers(bead, config.links));
  const terms = $derived(parseTerms(filters.query));
  const titleParts = $derived(terms.length > 0 ? highlight(bead.title, terms) : null);
  const snippet = $derived(terms.length > 0 ? snippetFor(bead, terms) : null);
  /** Who the bead waits on (waiting labels, see attention.waitingPrefix), shown as one chip; none once done. */
  const waiting = $derived(done ? [] : waitingPeople(bead.labels, waitingPrefixIn(config.attention)));
  const waitingNames = $derived(waiting.map((w) => w.name));
  const due = $derived(dueInfo(bead, { now, deferred, done }));
  const priorityName = $derived(config.priorities[bead.priority] ?? `P${bead.priority}`);
  const other = $derived(bead.assignee !== null && bead.assignee !== "" && bead.assignee !== config.me);
  /** The meta row's tags after the priority, in display order. */
  const tags = $derived(
    metaTags({
      blocked: blocked.blocked,
      fold: !!fold,
      bucket: !!bucket,
      epic: !!epic,
      waiting: waiting.length > 0,
      who: other,
      due: !!due,
    }),
  );
  const blockedTitle = $derived(
    blocked.by.length > 0 ? `Blocked by ${blocked.by.join(", ")}` : blocked.blocked ? "Blocked" : "",
  );
</script>

<div
  class="card"
  class:is-drag-source={dragging}
  class:is-ghost={ghost}
  class:is-deferred={deferred}
  class:is-sub={sub}
  class:is-focused={ringed}
  data-id={ghost ? undefined : bead.id}
  data-flip={ghost ? undefined : bead.id}
  data-ctx={ghost ? undefined : "card"}
  data-p={bead.priority}
  role="button"
  tabindex={ghost ? -1 : tabindex}
  aria-hidden={ghost ? "true" : undefined}
  aria-label="{bead.id}: {bead.title}"
>
  <div class="card-head">
    <div class="card-title">
      {#if showTypeOnCard(bead.issue_type)}<TypeIcon type={bead.issue_type} />{/if}
      {#if titleParts}{#each titleParts as p, i (i)}{#if p.mark}<mark>{p.text}</mark
            >{:else}{p.text}{/if}{/each}{:else}{bead.title}{/if}
    </div>
    {#if extRef}
      {#if extRef.url}
        {@const url = extRef.url}
        <!-- Mouse affordance only: g x opens the same link from the keyboard. The board ignores clicks and drags that start on a button. -->
        <button
          type="button"
          class="ext-ref"
          tabindex="-1"
          aria-label="Open {extRef.label}"
          use:tooltip={extTip}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={(e) => {
            e.stopPropagation();
            openExternal(url);
          }}>{@render extIcon()}</button
        >
      {:else}
        <span class="ext-ref" use:tooltip={extTip}>{@render extIcon()}<span class="sr-only">{extTip}</span></span>
      {/if}
    {/if}
    {#each linkMarkers as marker (marker.from)}
      {@const tip = cardLinkTip(marker)}
      <!-- Mouse affordance only, like the external-ref icon: the modal lists every link. One link opens it; several open a popover. -->
      <button
        type="button"
        class="ext-ref link-marker"
        tabindex="-1"
        aria-label={tip}
        aria-haspopup={marker.links.length > 1 ? "menu" : undefined}
        use:tooltip={tip}
        onpointerdown={(e) => e.stopPropagation()}
        onclick={(e) => {
          e.stopPropagation();
          const [only] = marker.links;
          if (marker.links.length === 1 && only) openExternal(only.url);
          else toggleLinkMenu(e.currentTarget, tip, marker.links);
        }}
        >{#if marker.icon === "pull-request"}{@render prIcon()}{:else}{@render linkIcon()}{/if}{#if marker.links.length > 1}<span
            class="link-count">{marker.links.length}</span
          >{/if}</button
      >
    {/each}
  </div>
  {#if snippet}
    <div class="card-hit">
      <span class="hit-field">{snippet.label}</span>
      {#each snippet.parts as p, i (i)}{#if p.mark}<mark>{p.text}</mark>{:else}{p.text}{/if}{/each}
    </div>
  {/if}
  <div class="card-meta">
    <span class="prio" use:tooltip={`P${bead.priority} · ${priorityName}`}><i></i>P{bead.priority}</span>
    {#each tags as tag (tag)}
      {#if tag === "blocked"}
        <span class="blocked" use:tooltip={blocked.by.length > 0 ? `${blockedTitle} (r to see)` : blockedTitle}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <circle cx="8" cy="8" r="5.5" /><path d="M4.2 11.8 11.8 4.2" />
          </svg>
          <span class="sr-only">{blockedTitle}</span>
        </span>
      {:else if tag === "fold" && fold}
        <!-- Mouse affordance only: z a folds from the keyboard. The board handles the click; pointerdown must not start a drag. -->
        <button
          type="button"
          class="fold"
          tabindex="-1"
          data-fold={fold.group}
          aria-expanded={!fold.folded}
          aria-label="{fold.folded ? 'Show' : 'Hide'} {fold.count} subtask{fold.count === 1 ? '' : 's'}"
          use:tooltip={{
            text: fold.folded ? `Show ${fold.count} subtask${fold.count === 1 ? "" : "s"}` : "Hide subtasks",
            command: "fold.toggle",
          }}
          onpointerdown={(e) => e.stopPropagation()}
          ><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
            ><path d="M4 6l4 4 4-4" /></svg
          >{#if fold.folded}<span>{fold.count}</span>{/if}</button
        >
      {:else if tag === "bucket" && bucket}
        <!-- Mouse affordance only, like the epic tag: f b filters by bucket from the keyboard, so no extra tab stop per card. -->
        <button
          type="button"
          class="bucket"
          use:tooltip={{ text: `${bucketTipText}${TAG_HINT}`, content: bucketTip }}
          tabindex="-1"
          onclick={(e) => bucketKey !== null && pick(filters.buckets, bucketKey, pickFromModifiers(e, "add"))}
          ><span class="bucket-name">{bucket.name}</span>{#if bucket.extra > 0}<b>+{bucket.extra}</b>{/if}</button
        >
      {:else if tag === "epic" && epic}
        <!-- Mouse affordance only: f e filters by epic from the keyboard and the bead's modal links to the epic, so no extra tab stop per card. -->
        <button
          type="button"
          class="epic-tag"
          style={epicStyle(epicColorKey(epic, config.epics.colorFrom))}
          use:tooltip={{ text: `Filter by epic: ${epic.title}${TAG_HINT}`, content: epicTip }}
          tabindex="-1"
          onclick={(e) => pick(filters.epics, epic.id, pickFromModifiers(e, "add"))}>{epicName}</button
        >
      {:else if tag === "waiting"}
        <span class="waiting" use:tooltip={`Waiting on ${waitingNames.join(", ")}`}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <circle cx="8" cy="5.5" r="2.6" /><path d="M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3" />
          </svg>
          <span class="waiting-text" aria-hidden="true"
            >waiting on {waitingNames[0]}{#if waiting.length > 1}<b>+{waiting.length - 1}</b>{/if}</span
          >
          <span class="sr-only">Waiting on {waitingNames.join(", ")}</span>
        </span>
      {:else if tag === "who" && other}
        <span class="who" use:tooltip={`Assigned to ${bead.assignee}`}>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <circle cx="8" cy="5.5" r="2.6" /><path d="M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3" />
          </svg>
          <span class="who-name" aria-hidden="true">{firstName(bead.assignee ?? "")}</span>
          <span class="sr-only">{bead.assignee}</span>
        </span>
      {:else if tag === "due" && due}
        <span class="card-due" data-tone={due.tone} use:tooltip={due.title}>{due.text}</span>
      {/if}
    {/each}
  </div>
</div>

{#snippet tagKeys()}
  <span class="tip-sub tag-keys"><Shortcut keys={["⌥"]} /> exclude · <Shortcut keys={["⌘"]} /> only</span>
{/snippet}

{#snippet bucketTip()}
  <span class="tip-line">{bucketTipText}</span>{@render tagKeys()}
{/snippet}

{#snippet epicTip()}
  <span class="tip-line">Filter by epic: {epic?.title}</span>{@render tagKeys()}
{/snippet}

{#snippet prIcon()}
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <circle cx="4.5" cy="3.5" r="1.5" /><circle cx="4.5" cy="12.5" r="1.5" /><circle cx="11.5" cy="12.5" r="1.5" />
    <path d="M4.5 5v6M11.5 11V6.5a2 2 0 0 0-2-2H7.5M9 3 7.5 4.5 9 6" />
  </svg>
{/snippet}

{#snippet linkIcon()}
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 0 1 4.5 9l1-1" />
  </svg>
{/snippet}

{#snippet extIcon()}
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
    <path d="M9 3h4v4M13 3 7.5 8.5M6 4H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-2" />
  </svg>
{/snippet}

<style>
  /* The tag tooltips' modifier line (drawn in the tooltip layer, still scoped here). */
  .tag-keys {
    margin-top: 0.2rem;
  }
  .tag-keys :global(kbd:first-child) {
    margin-left: 0;
  }
  .card {
    position: relative;
    flex: none;
    padding: var(--card-pad);
    background: var(--surface-raised);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-raised);
    cursor: var(--pointer);
    user-select: none;
    -webkit-user-select: none;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  .card:hover {
    border-color: var(--card-hover-border);
  }
  .card:focus {
    outline: none;
  }
  .card:focus-visible,
  .card.is-focused {
    outline: 2px solid var(--focus);
    outline-offset: 1px;
  }
  .card.is-deferred {
    opacity: 0.55;
  }
  .card.is-deferred:hover,
  .card.is-deferred:focus-visible,
  .card.is-deferred.is-focused {
    opacity: 1;
  }
  .card.is-drag-source {
    opacity: 0.3;
  }
  .card.is-ghost {
    border-color: var(--accent-line);
    box-shadow: var(--shadow-drag);
    opacity: 1;
  }
  /* A subtask: slimmer, indented, with a grey bar on the left edge and no tree lines. */
  .card.is-sub {
    --card-pad: 8px 10px 7px;
    --meta-gap: 6px;
    margin-left: 10px;
    box-shadow:
      var(--shadow-raised),
      inset 2px 0 0 var(--border-strong);
  }
  :global(.app[data-density="compact"]) .card.is-sub {
    --card-pad: 5px 10px;
    --meta-gap: 4px;
  }
  .card-head {
    display: flex;
    align-items: flex-start;
    gap: 4px;
  }
  .card-head .card-title {
    flex: 1;
    min-width: 0;
  }
  .card.is-sub .card-title {
    font-size: 13px;
  }
  .card-title {
    color: var(--text);
    font-weight: var(--title-weight);
    font-size: 13.5px;
    line-height: 1.35;
    display: -webkit-box;
    -webkit-line-clamp: var(--title-lines);
    line-clamp: var(--title-lines);
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }
  mark {
    background: var(--accent-subtle);
    color: inherit;
  }
  .card-hit {
    margin-top: 6px;
    color: var(--text-subtle);
    font-size: 12px;
    line-height: 1.4;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .hit-field {
    margin-right: 4px;
    color: var(--text-muted);
    font-family: var(--font-label);
    font-size: 10.5px;
    font-weight: var(--label-weight);
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
  }
  .card-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: var(--meta-gap);
    min-width: 0;
    font-size: 12px;
    color: var(--text-subtle);
  }
  .prio {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex: none;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .prio i {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-dot);
    background: var(--p);
  }
  .blocked {
    display: inline-flex;
    flex: none;
    color: var(--text-subtle);
  }
  .blocked svg,
  .who svg {
    width: 12px;
    height: 12px;
    flex: none;
  }
  .fold {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex: none;
    height: 19px;
    padding: 0 3px;
    margin: 0 -3px;
    border: 0;
    border-radius: var(--radius-tag);
    background: none;
    color: var(--text-subtle);
    font: inherit;
    font-family: var(--font-mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    cursor: var(--pointer);
  }
  .fold:hover {
    color: var(--text);
    background: var(--surface-sunken);
  }
  .fold svg {
    width: 12px;
    height: 12px;
    flex: none;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .fold[aria-expanded="false"] svg {
    transform: rotate(-90deg);
  }
  .bucket {
    margin: 0;
    background: none;
    font-family: inherit;
    cursor: var(--pointer);
    display: inline-flex;
    flex: none;
    align-items: center;
    min-width: 0;
    max-width: calc(100% - 100px);
    height: 19px;
    padding: 0 6px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-tag);
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 17px;
    white-space: nowrap;
  }
  .bucket:hover {
    border-color: var(--text-subtle);
    color: var(--text);
  }
  .bucket-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bucket b {
    flex: none;
    font-weight: inherit;
    color: var(--text-subtle);
    margin-left: 3px;
  }
  /* The epic tag gives way first: a far larger shrink factor than every sibling. */
  .epic-tag {
    flex: 0 1000 auto;
    min-width: 48px;
    height: 19px;
    margin: 0;
    padding: 0 7px;
    border: 0;
    border-radius: var(--radius-tag);
    background: var(--epic-bg, var(--surface-sunken));
    color: var(--epic-fg, var(--text-muted));
    font-size: 11.5px;
    font-weight: var(--title-weight);
    line-height: 19px;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: var(--pointer);
  }
  .epic-tag:hover {
    filter: brightness(1.06);
  }
  /* An icon at the title's end, top-aligned with its first line; quieter than priority, blocked and the epic tag. */
  .ext-ref {
    display: inline-flex;
    flex: none;
    margin: 1px -3px 0 0;
    padding: 2px 3px;
    border: 0;
    border-radius: var(--radius-tag);
    background: none;
    color: var(--external-ref-text);
  }
  button.ext-ref {
    cursor: var(--pointer);
  }
  button.ext-ref:hover {
    background: var(--surface-sunken);
  }
  .ext-ref svg {
    width: 12px;
    height: 12px;
  }
  .link-marker {
    align-items: center;
    gap: 1px;
  }
  .link-count {
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 12px;
    font-variant-numeric: tabular-nums;
  }
  .waiting {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 130px;
    height: 19px;
    padding: 0 6px 0 5px;
    border-radius: var(--radius-pill);
    background: var(--surface-sunken);
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 19px;
    white-space: nowrap;
  }
  .waiting svg {
    width: 12px;
    height: 12px;
    flex: none;
  }
  .waiting-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .waiting b {
    margin-left: 3px;
    color: var(--text-subtle);
    font-weight: inherit;
  }
  .who {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 0 1 auto;
    min-width: 0;
    max-width: 90px;
    color: var(--text-muted);
  }
  .who-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .card-due {
    flex: none;
    margin-left: auto;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .card-due[data-tone="soon"] {
    color: var(--warning-text);
  }
  .card-due[data-tone="overdue"] {
    color: var(--danger-text);
  }
</style>
