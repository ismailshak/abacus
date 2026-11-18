<!--
  Keeps the Dock badge at the number of overdue beads (selectOverdue in lib/attention.ts), in the desktop
  app only, and clears it when attention.dockBadge is off. Mounted in the shell, not in the drawer, so it
  runs whether or not the Big Picture is showing. Overdue depends on due dates alone, so there is no
  need to fetch /api/waiting.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { selectOverdue } from "../lib/attention.ts";
  import { getApp } from "../lib/context.ts";

  const { store, config } = getApp();

  let now = $state(Date.now());
  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  // A number, so the effect below only reruns when the count itself changes. Off counts as 0: the
  // badge is cleared once and never touched again.
  const count = $derived(
    !store.loaded
      ? null
      : !config.attention.dockBadge
        ? 0
        : selectOverdue({
            beads: [...store.beads.values()],
            byId: store.index.byId,
            now,
            me: config.me,
            settings: config.attention,
          }).length,
  );

  $effect(() => {
    const n = count;
    if (n === null) return;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().setBadgeCount(n > 0 ? n : undefined))
      .catch((err: unknown) => console.error("dock badge failed", err));
  });
</script>
