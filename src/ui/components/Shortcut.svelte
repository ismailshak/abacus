<!--
  A key hint as caps: one <kbd> per key. Give `command` (a keys.ts command, e.g. "theme.menu") and the first
  key bound to it is shown, read from the keymap so it stays right when a binding changes; renders nothing
  when the command has no key. Or give `keys`: a key sequence as in keys.ts ("z a", "S-ArrowLeft") or the
  caps already split ("Shift", "←"). The look is the global kbd rule in app.css.
-->
<script lang="ts">
  import { keyCaps, sequencesFor } from "../lib/keys.ts";

  interface Props {
    command?: string;
    keys?: string | readonly string[];
  }

  const { command, keys }: Props = $props();

  const caps = $derived.by(() => {
    if (keys !== undefined) return typeof keys === "string" ? keyCaps(keys) : keys;
    const seq = command ? sequencesFor(command)[0] : undefined;
    return seq === undefined ? [] : keyCaps(seq);
  });
</script>

{#each caps as cap, i (i)}<kbd>{cap}</kbd>{/each}
