<!--
  The macOS menu bar's own items (lib/menu-bar.ts), in the desktop app only. Installs them once, then
  greys out the ones whose keys would not run as the key scope changes (a dialog opens, the view switches).
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { currentScope } from "../lib/keyboard.ts";
  import type { MenuBarHandle } from "../lib/menu-bar.ts";

  let bar = $state.raw<MenuBarHandle | null>(null);
  // Derived, so the effect below reruns when anything the scope depends on changes.
  const scope = $derived(currentScope());

  onMount(() => {
    void import("../lib/menu-bar.ts")
      .then(({ installMenuBar }) => installMenuBar(currentScope()))
      .then((b) => (bar = b))
      .catch((err: unknown) => console.error("menu bar failed", err));
  });

  $effect(() => {
    bar?.setScope(scope);
  });
</script>
