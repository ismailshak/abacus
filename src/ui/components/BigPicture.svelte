<!--
  The Big Picture view: the epic tree above, scrolling on its own, and the needs-attention drawer along
  the bottom. Which of the two keys act on is bigPicture.pane (lib/view.svelte.ts); focusing into a
  pane makes it the active one.
-->
<script lang="ts">
  import { bigPicture } from "../lib/view.svelte.ts";
  import AttentionDrawer from "./AttentionDrawer.svelte";
  import EpicTree from "./EpicTree.svelte";
</script>

<main class="big-picture">
  <div class="tree-pane" onfocusin={() => (bigPicture.pane = "tree")}>
    <EpicTree />
  </div>
  <AttentionDrawer />
</main>

<style>
  .big-picture {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
  }
  .tree-pane {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: var(--scrollbar-width);
    scrollbar-color: var(--scrollbar-color);
  }
</style>
