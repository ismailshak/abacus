<!--
  The head of a bead modal section as a fold toggle: a chevron and the section's name, placed inside
  its <h3>. The section itself takes class:folded={isFolded(section)}; bead.css hides all but its header.
-->
<script lang="ts">
  import { isFolded, toggleFold } from "../../lib/section-folds.svelte.ts";

  interface Props {
    /** The section's data-section name. */
    section: string;
    label: string;
  }
  const { section, label }: Props = $props();
</script>

<button type="button" class="fold" aria-expanded={!isFolded(section)} onclick={() => toggleFold(section)}
  ><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"
    ><path d="M4 6l4 4 4-4" /></svg
  >{label}</button
>
