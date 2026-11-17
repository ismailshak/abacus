<!--
  The relations bar of the dependency peek (hold r): what the anchor card is linked to, grouped by role,
  including relatives that are not on the board (dashed, inactive). Fixed to the bottom of the window
  so showing it never reflows the board. Clicking a chip for something on the board hands its element
  id to `onpick`.
-->
<script lang="ts">
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import type { Bead } from "../../shared/types.ts";
  import { shortTitle } from "../lib/bead-info.ts";
  import type { PeekGroup, PeekTarget } from "../lib/peek.ts";

  interface Props {
    anchor: Bead;
    groups: PeekGroup[];
    byId: ReadonlyMap<string, Bead>;
    onpick: (stop: string) => void;
  }

  const { anchor, groups, byId, onpick }: Props = $props();

  /** At most this many chips per group; the rest are a count. */
  const MAX = 4;

  function titleOf(t: PeekTarget): string {
    const b = byId.get(t.id);
    const where =
      t.stop === t.id
        ? b?.status
        : t.stop === null
          ? `${b?.status ?? "unknown"}, not on the board`
          : "in a folded group";
    return `${t.id}: ${b?.title ?? ""} (${where})`;
  }
</script>

<!-- Pointer-down must not take focus from the card the board has focused. -->
<div class="relbar" role="region" aria-label="Relations of {anchor.id}" onpointerdown={(e) => e.preventDefault()}>
  <span class="anchor" use:tooltip={anchor.title}>{anchor.id}</span>
  {#each groups as g (g.role)}
    <span class="grp" data-role={g.role}>
      <i></i><b>{g.heading}</b>
      {#each g.targets.slice(0, MAX) as t (t.id)}
        {@const b = byId.get(t.id)}
        <button
          type="button"
          class="ref"
          class:is-off={t.stop === null}
          class:is-closed={b?.status === "closed"}
          use:tooltip={titleOf(t)}
          tabindex={t.stop === null ? -1 : undefined}
          aria-disabled={t.stop === null}
          onclick={() => t.stop !== null && onpick(t.stop)}
          ><code>{t.id}</code><span>{shortTitle(b?.title ?? "")}</span></button
        >
      {/each}
      {#if g.targets.length > MAX}<span class="none">+{g.targets.length - MAX} more</span>{/if}
    </span>
  {:else}
    <span class="none">No blockers or links</span>
  {/each}
</div>

<style>
  .relbar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 34px;
    padding: 5px 20px;
    border-top: 1px solid var(--chrome-border);
    background: var(--chrome-bg);
    color: var(--chrome-muted);
    font-size: 12px;
    overflow-x: auto;
    white-space: nowrap;
    scrollbar-width: none;
  }
  .anchor {
    color: var(--chrome-text);
    font-family: var(--font-mono);
    font-size: 11.5px;
  }
  .grp {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .grp + .grp {
    padding-left: 14px;
    border-left: 1px solid var(--chrome-border);
  }
  .grp[data-role="blocker"] {
    --rel: var(--rel-blocker);
  }
  .grp[data-role="blocked"] {
    --rel: var(--rel-blocked);
  }
  .grp[data-role="related"] {
    --rel: var(--rel-related);
  }
  .grp > i {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: var(--radius-dot);
    background: var(--rel);
  }
  .grp > b {
    color: var(--text-muted);
    font-weight: var(--strong-weight);
  }
  .ref {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 260px;
    height: 22px;
    padding: 0 7px;
    border: 1px solid var(--border);
    border-radius: var(--radius-tag);
    background: var(--surface-raised);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .ref code {
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 11px;
  }
  .ref span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ref.is-off {
    border-style: dashed;
    background: none;
    color: var(--text-subtle);
    cursor: default;
  }
  .ref.is-closed span {
    text-decoration: line-through;
    text-decoration-color: var(--text-subtle);
  }
  .none {
    color: var(--text-subtle);
  }
</style>
