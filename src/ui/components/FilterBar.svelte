<!--
  The filter row under the top bar: Epic, Bucket, Type, Labels, Priority and Assignee popovers,
  the Linked toggle, and on the right the match count and Clear all. Different filters
  combine with AND; inside one popover, included values OR and excluded values always remove
  (see lib/filter.ts).
-->
<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { bucketName, epicColorKey, shortTitle } from "../lib/bead-info.ts";
  import { getApp } from "../lib/context.ts";
  import { epicStyle } from "../lib/epic.svelte.ts";
  import {
    NO_ASSIGNEE,
    NO_BUCKET,
    isFilterActive,
    noPicks,
    pick,
    pickState,
    type FacetCounts,
    type Picks,
  } from "../lib/filter.ts";
  import { clearFilters, filters, filterUi, type FilterMenuName } from "../lib/filters.svelte.ts";
  import { registerCommands } from "../lib/keyboard.ts";
  import FilterMenu, { type MenuOption, type TriggerItem, type TriggerValue } from "./FilterMenu.svelte";

  interface Props {
    /** Cards on the board after filtering. */
    matches: number;
    /** Cards the board would show without the filter. */
    total: number;
    /** Faceted counts; computed only while a popover is open. */
    facets: FacetCounts | null;
  }

  const { matches, total, facets }: Props = $props();
  const { store, config } = getApp();

  const active = $derived(isFilterActive(filters));

  const byName = (a: MenuOption, b: MenuOption) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
  /** Every option seen, plus any picked value the population lacks. */
  const keysOf = <K,>(map: Map<K, number> | undefined, p: Picks<K>): K[] => [
    ...new Set([...(map?.keys() ?? []), ...p.include, ...p.exclude]),
  ];

  // ── Names ────────────────────────────────────────────────────────────────

  function epicName(id: string): string {
    const e = store.beads.get(id);
    return e ? shortTitle(e.title) : id;
  }
  /** An epic's colour key; an epic that isn't loaded is coloured by its id. */
  function epicKey(id: string): string {
    const e = store.beads.get(id);
    return e ? epicColorKey(e, config.epics.colorFrom) : id;
  }
  const bucketLabel = (k: string) => (k === NO_BUCKET ? "No bucket" : bucketName(k, config));
  function assigneeLabel(k: string): string {
    if (k === NO_ASSIGNEE) return "Unassigned";
    return config.me && k === config.me ? "Me" : k;
  }

  // ── Options (read only while that popover is open) ─────────────────────

  function epicOptions(): MenuOption[] {
    const opts = keysOf(facets?.epics, filters.epics).map((id): MenuOption & { closed: boolean } => {
      const name = epicName(id);
      const closed = store.beads.get(id)?.status === "closed";
      return {
        key: id,
        label: name,
        hint: store.beads.has(id) ? undefined : "not found",
        count: facets?.epics.get(id) ?? 0,
        state: pickState(filters.epics, id),
        group: closed ? "Closed" : "Open",
        tagStyle: epicStyle(epicKey(id)),
        closed,
      };
    });
    return [...opts.filter((o) => !o.closed).sort(byName), ...opts.filter((o) => o.closed).sort(byName)];
  }

  function bucketOptions(): MenuOption[] {
    const keys = keysOf(facets?.buckets, filters.buckets);
    const row = (k: string): MenuOption => ({
      key: k,
      label: bucketLabel(k),
      count: facets?.buckets.get(k) ?? 0,
      state: pickState(filters.buckets, k),
    });
    return [
      ...keys
        .filter((k) => k !== NO_BUCKET)
        .map(row)
        .sort(byName),
      row(NO_BUCKET),
    ];
  }

  function typeOptions(): MenuOption[] {
    return keysOf(facets?.types, filters.types)
      .map((k) => ({
        key: k,
        label: k,
        count: facets?.types.get(k) ?? 0,
        state: pickState(filters.types, k),
        typeIcon: k,
      }))
      .sort(byName);
  }

  function labelOptions(): MenuOption[] {
    return keysOf(facets?.labels, filters.labels)
      .map((k) => ({ key: k, label: k, count: facets?.labels.get(k) ?? 0, state: pickState(filters.labels, k) }))
      .sort(byName);
  }

  function priorityOptions(): MenuOption[] {
    return [0, 1, 2, 3, 4].map((p) => ({
      key: String(p),
      label: `P${p}`,
      hint: config.priorities[p],
      count: facets?.priorities.get(p) ?? 0,
      state: pickState(filters.priorities, p),
      dot: p,
    }));
  }

  function assigneeOptions(): MenuOption[] {
    const pinned = [...(config.me ? [config.me] : []), NO_ASSIGNEE];
    const row = (k: string): MenuOption => ({
      key: k,
      label: assigneeLabel(k),
      count: facets?.assignees.get(k) ?? 0,
      state: pickState(filters.assignees, k),
    });
    const others = keysOf(facets?.assignees, filters.assignees).filter((k) => !pinned.includes(k));
    return [...pinned.map(row), ...others.map(row).sort(byName)];
  }

  // ── Trigger labels ───────────────────────────────────────────────────────

  /** The first value and "+N", or every value when `all` (priority has at most five). */
  function trigger(prefix: string | null, items: TriggerItem[], all = false): TriggerValue | null {
    if (items.length === 0) return null;
    return all ? { prefix, items, more: 0 } : { prefix, items: items.slice(0, 1), more: items.length - 1 };
  }
  /** Trigger items for picks: the includes, then the excludes. */
  const itemsOf = <K,>(p: Picks<K>, item: (k: K) => TriggerItem): TriggerItem[] => [
    ...p.include.map(item),
    ...p.exclude.map((k) => ({ ...item(k), excluded: true })),
  ];
  const plain = (label: (k: string) => string) => (k: string) => ({ key: k, label: label(k) });

  /** Tone styles for a whole filter control (see TriggerValue.tone). */
  const epicTone = (id: string) =>
    `${epicStyle(epicKey(id))};--tone-bg:var(--epic-bg);--tone-fg:var(--epic-fg);` +
    `--tone-line:color-mix(in srgb, var(--epic-fg) 30%, var(--epic-bg))`;
  const priorityTone = (p: number) =>
    `--tone-bg:color-mix(in srgb, var(--priority-${p}) 18%, transparent);--tone-fg:var(--chrome-text);` +
    `--tone-line:color-mix(in srgb, var(--priority-${p}) 60%, transparent)`;

  // An epic filter takes the first included epic's colour; excludes alone keep the accent.
  const epicValue = $derived.by(() => {
    const v = trigger(
      "Epic",
      itemsOf(filters.epics, (id) => ({ key: id, label: epicName(id) })),
    );
    return v && !v.items[0]!.excluded ? { ...v, tone: epicTone(v.items[0]!.key) } : v;
  });
  const bucketValue = $derived(trigger("Bucket", itemsOf(filters.buckets, plain(bucketLabel))));
  const typeValue = $derived(
    trigger(
      "Type",
      itemsOf(filters.types, (k) => ({ key: k, label: k, typeIcon: k })),
    ),
  );
  const labelCount = $derived(filters.labels.include.length + filters.labels.exclude.length);
  const labelValue = $derived(
    trigger(
      labelCount > 1 ? "Labels" : "Label",
      itemsOf(
        filters.labels,
        plain((k) => k),
      ),
    ),
  );
  // One included priority tints the whole control; anything else keeps the accent and shows a dot each.
  const priorityValue = $derived.by(() => {
    const inc = [...filters.priorities.include].sort();
    const exc = [...filters.priorities.exclude].sort();
    if (inc.length === 1 && exc.length === 0)
      return {
        prefix: null,
        items: [{ key: String(inc[0]), label: `P${inc[0]}` }],
        more: 0,
        tone: priorityTone(inc[0]!),
      };
    return trigger(
      null,
      itemsOf({ include: inc, exclude: exc }, (p) => ({ key: String(p), label: `P${p}`, dot: p })),
      true,
    );
  });
  const assigneeValue = $derived(trigger("Assignee", itemsOf(filters.assignees, plain(assigneeLabel))));

  function clearAll(): void {
    clearFilters();
    filterUi.open = null;
  }

  const open = (name: FilterMenuName) => () => {
    filterUi.open = name;
  };

  $effect(() =>
    registerCommands({
      "filter.epic": open("epic"),
      "filter.bucket": open("bucket"),
      "filter.labels": open("label"),
      "filter.type": open("type"),
      "filter.priority": open("priority"),
      "filter.assignee": open("assignee"),
      "filter.linked": () => {
        filters.linked = !filters.linked;
      },
      "filter.clear": clearAll,
    }),
  );
</script>

<div class="filterbar" role="toolbar" aria-label="Filters">
  <FilterMenu
    name="epic"
    title="Epic"
    value={epicValue}
    options={epicOptions}
    multi
    searchable
    onPick={(k, how) => pick(filters.epics, k, how)}
    onClear={() => (filters.epics = noPicks())}
  />
  <FilterMenu
    name="bucket"
    title="Bucket"
    value={bucketValue}
    options={bucketOptions}
    multi
    searchable={(facets?.buckets.size ?? 0) > 8}
    onPick={(k, how) => pick(filters.buckets, k, how)}
    onClear={() => (filters.buckets = noPicks())}
  />
  <FilterMenu
    name="type"
    title="Type"
    value={typeValue}
    options={typeOptions}
    multi
    searchable={(facets?.types.size ?? 0) > 8}
    onPick={(k, how) => pick(filters.types, k, how)}
    onClear={() => (filters.types = noPicks())}
  />
  <FilterMenu
    name="label"
    title="Labels"
    value={labelValue}
    options={labelOptions}
    multi
    searchable={(facets?.labels.size ?? 0) > 8}
    onPick={(k, how) => pick(filters.labels, k, how)}
    onClear={() => (filters.labels = noPicks())}
  />
  <FilterMenu
    name="priority"
    title="Priority"
    value={priorityValue}
    options={priorityOptions}
    multi
    searchable={false}
    onPick={(k, how) => pick(filters.priorities, Number(k), how)}
    onClear={() => (filters.priorities = noPicks())}
  />
  <FilterMenu
    name="assignee"
    title="Assignee"
    value={assigneeValue}
    options={assigneeOptions}
    multi
    searchable={(facets?.assignees.size ?? 0) > 8}
    onPick={(k, how) => pick(filters.assignees, k, how)}
    onClear={() => (filters.assignees = noPicks())}
  />
  <button
    class="chip"
    class:is-active={filters.linked}
    type="button"
    aria-pressed={filters.linked}
    use:tooltip={{ text: "Only beads with an external link", command: "filter.linked" }}
    onclick={() => (filters.linked = !filters.linked)}
  >
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
      <path d="M6.5 9.5 9.5 6.5M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1" />
    </svg>
    Linked
  </button>
  <span class="spacer"></span>
  {#if store.loaded}
    <span class="count" aria-live="polite">
      {#if active}<b>{matches}</b> of {total} {total === 1 ? "card" : "cards"}{:else}{total}
        {total === 1 ? "card" : "cards"}{/if}
    </span>
  {/if}
  {#if active}
    <span class="sep" aria-hidden="true">·</span>
    <button class="clear-all" type="button" onclick={clearAll}>Clear all</button>
  {/if}
</div>

<style>
  .filterbar {
    flex: none;
    position: relative;
    z-index: 5;
    height: 40px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 20px;
    background: var(--chrome-bg);
    color: var(--chrome-text);
    border-bottom: 1px solid var(--chrome-border);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--chrome-border);
    border-radius: var(--radius-control);
    background: none;
    color: var(--chrome-muted);
    font-size: 12.5px;
    cursor: var(--pointer);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .chip:hover {
    color: var(--chrome-text);
    border-color: var(--border-strong);
  }
  .chip.is-active {
    background: var(--accent-subtle);
    border-color: var(--accent-line);
    color: var(--chrome-text);
  }
  .chip svg {
    width: 13px;
    height: 13px;
  }
  .spacer {
    flex: 1;
  }
  .count {
    color: var(--chrome-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .count b {
    color: var(--chrome-text);
    font-weight: var(--strong-weight);
  }
  .sep {
    color: var(--chrome-muted);
    font-size: 12px;
  }
  .clear-all {
    padding: 2px 4px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--accent);
    font-size: 12px;
    cursor: var(--pointer);
  }
  .clear-all:hover {
    color: var(--accent-hover);
    text-decoration: underline;
  }
</style>
