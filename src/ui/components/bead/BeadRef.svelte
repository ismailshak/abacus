<!--
  A bead named in a list: its id, title and status (struck through when closed), laid out as one row that fills
  the button around it. Give `id` alone for a bead the board does not hold ("(unknown bead)").
-->
<script lang="ts">
  import type { Bead } from "../../../shared/types.ts";
  import { getApp } from "../../lib/context.ts";

  interface Props {
    id: string;
    bead?: Bead | undefined;
  }

  const { id, bead }: Props = $props();
  const { config } = getApp();
  const statusName = (s: string) => config.statusNames[s] ?? s;
</script>

<span class="ref">
  <span class="id">{id}</span>
  <span class="t">{bead?.title ?? "(unknown bead)"}</span>
  {#if bead}<span class="st" data-closed={bead.status === "closed"}>{statusName(bead.status)}</span>{/if}
</span>

<style>
  .ref {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 13px;
  }
  .id {
    flex: none;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-muted);
  }
  .t {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .st {
    flex: none;
    font-size: 11.5px;
    color: var(--text-subtle);
  }
  .st[data-closed="true"] {
    text-decoration: line-through;
  }
</style>
