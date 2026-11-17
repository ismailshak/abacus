<!--
  The icon of a bead's issue type, before the card title and the type in the detail modal.
  Muted, except bugs, which take the danger token. Colours come only from var(--token).
-->
<script lang="ts">
  import { typeIcon } from "../lib/type-icons.ts";

  interface Props {
    type: string;
  }

  const { type }: Props = $props();
  const icon = $derived(typeIcon(type));
</script>

<svg
  class="type-icon"
  class:is-bug={type === "bug"}
  viewBox="0 0 16 16"
  fill="none"
  stroke="currentColor"
  stroke-width="1.3"
  stroke-linecap="round"
  stroke-linejoin="round"
  role="img"
  aria-label={type}
>
  <title>{type}</title>
  {#each icon.paths as d (d)}<path {d} />{/each}
</svg>

<style>
  .type-icon {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 5px;
    vertical-align: -1px;
    color: var(--text-subtle);
  }
  .type-icon.is-bug {
    color: var(--danger-text);
  }
</style>
