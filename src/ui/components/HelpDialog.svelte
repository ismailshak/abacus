<!-- Keyboard shortcuts, generated from the keymap in lib/keys.ts. -->
<script lang="ts">
  import { helpGroups } from "../lib/keys.ts";
  import { ui } from "../lib/ui.svelte.ts";

  let dialog = $state<HTMLDialogElement>();

  $effect(() => {
    if (!dialog) return;
    if (ui.helpOpen && !dialog.open) dialog.showModal();
    else if (!ui.helpOpen && dialog.open) dialog.close();
  });

  const NAMES: Record<string, string> = {
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Enter: "↵",
    Space: "Space",
    Escape: "Esc",
  };

  const MODS: [string, string][] = [
    ["C-", "Ctrl"],
    ["A-", "Alt"],
    ["M-", "⌘"],
    ["S-", "Shift"],
  ];

  /** "S-ArrowLeft" -> ["Shift", "←"]; "g x" -> ["g", "x"]. */
  function keyCaps(seq: string): string[] {
    return seq.split(" ").flatMap((k) => {
      const mods: string[] = [];
      let base = k;
      for (const [prefix, name] of MODS) {
        if (base.length > 2 && base.startsWith(prefix)) {
          mods.push(name);
          base = base.slice(2);
        }
      }
      return [...mods, NAMES[base] ?? base];
    });
  }

  const groups = helpGroups();
</script>

<dialog
  class="help"
  bind:this={dialog}
  onclose={() => (ui.helpOpen = false)}
  onclick={(e) => e.target === dialog && (ui.helpOpen = false)}
  aria-labelledby="help-title"
>
  <h2 id="help-title" class="label">Keyboard shortcuts</h2>
  {#each groups as [group, rows] (group)}
    <h3 class="label">{group}</h3>
    <dl>
      {#each rows as row (row.label)}
        <dt>{row.label}</dt>
        <dd>
          {#each row.seqs as seq, i (seq)}
            {#if i > 0}<span class="or">{row.range ? "to" : "or"}</span>{/if}
            {#each keyCaps(seq) as cap, j (j)}<kbd>{cap}</kbd>{/each}
          {/each}
        </dd>
      {/each}
    </dl>
  {/each}
  <p class="foot">
    Hold <kbd>r</kbd>: show dependencies of the hovered (or focused) card.
  </p>
  <p class="foot">Every drag has a key: focus a card, then <kbd>H</kbd> or <kbd>L</kbd> moves it a lane.</p>
</dialog>

<style>
  /* showModal() focuses the dialog itself, which would draw the global focus ring around the whole box. */
  .help:focus-visible {
    outline: none;
  }
  .help {
    width: min(580px, calc(100vw - 64px));
    padding: 20px 24px 22px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
  }
  .help::backdrop {
    background: var(--scrim);
  }
  h2 {
    margin: 0 0 12px;
  }
  h3 {
    margin: 16px 0 8px;
    color: var(--text-subtle);
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px 16px;
    margin: 0;
    font-size: 13px;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .or {
    margin: 0 4px;
    color: var(--text-subtle);
    font-size: 11px;
  }
  .foot + .foot {
    margin-top: 6px;
  }
  .foot {
    margin: 16px 0 0;
    font-size: 12px;
    color: var(--text-subtle);
  }
</style>
