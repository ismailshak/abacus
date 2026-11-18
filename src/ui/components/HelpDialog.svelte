<!-- Keyboard shortcuts, generated from the keymap in lib/keys.ts and led by the context help was opened from. -->
<script lang="ts">
  import { helpSections, sequencesFor, type HelpRow } from "../lib/keys.ts";
  import { ui } from "../lib/ui.svelte.ts";
  import Shortcut from "./Shortcut.svelte";

  let dialog = $state<HTMLDialogElement>();
  let elsewhere = $state<HTMLDetailsElement>();

  $effect(() => {
    if (!dialog) return;
    if (ui.helpOpen && !dialog.open) {
      dialog.showModal();
      // showModal() focuses the first focusable child (the Elsewhere toggle) and rings it; keep focus on the dialog instead.
      dialog.focus();
    } else if (!ui.helpOpen && dialog.open) dialog.close();
  });

  // Unfolding from the keyboard should bring the section into view in a short window.
  $effect(() => {
    if (ui.helpElsewhere) elsewhere?.scrollIntoView({ block: "nearest" });
  });

  const toggleKeys = sequencesFor("help.elsewhere");

  const sections = $derived(helpSections(ui.helpScope));
</script>

{#snippet rows(list: HelpRow[])}
  <dl>
    {#each list as row (row.command)}
      <dt>{row.label}</dt>
      <dd>
        {#each row.seqs as seq, i (seq)}
          {#if i > 0}<span class="or">{row.range ? "to" : "or"}</span>{/if}
          <Shortcut keys={seq} />
        {/each}
      </dd>
    {/each}
  </dl>
{/snippet}

<dialog
  class="help"
  tabindex="-1"
  bind:this={dialog}
  onclose={() => (ui.helpOpen = false)}
  onclick={(e) => e.target === dialog && (ui.helpOpen = false)}
  aria-labelledby="help-title"
>
  <h2 id="help-title" class="label">Keyboard shortcuts <span class="where">– {sections.title}</span></h2>
  <div class="grid">
    {#each sections.here as [group, list] (group)}
      <section>
        <h3 class="label">{group}</h3>
        {@render rows(list)}
      </section>
    {/each}
    {#if sections.everywhere.length > 0}
      <section>
        <h3 class="label">Everywhere</h3>
        {@render rows(sections.everywhere)}
      </section>
    {/if}
  </div>
  {#if sections.elsewhere.length > 0}
    <!-- Keys for other places, folded away so the current context stays short. -->
    <details class="other" bind:this={elsewhere} bind:open={ui.helpElsewhere}>
      <summary
        ><span class="label">Elsewhere</span>
        <span class="toggle-keys">
          {#each toggleKeys as seq, i (seq)}
            {#if i > 0}<span class="or">or</span>{/if}
            <Shortcut keys={seq} />
          {/each}
        </span></summary
      >
      <div class="grid dim">
        {#each sections.elsewhere as [group, list] (group)}
          <section>
            <h3 class="label">{group}</h3>
            {@render rows(list)}
          </section>
        {/each}
      </div>
    </details>
  {/if}
</dialog>

<style>
  /* showModal() focuses the dialog itself, which would draw the global focus ring around the whole box. */
  .help:focus-visible {
    outline: none;
  }
  .help {
    width: min(1040px, calc(100vw - 64px));
    max-height: calc(100vh - 64px);
    overflow-y: auto;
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
    margin: 0 0 4px;
  }
  .where {
    color: var(--text-subtle);
  }
  .other {
    margin-top: 22px;
  }
  summary {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--text-subtle);
    cursor: var(--pointer);
  }
  summary::before {
    content: "▸";
    font-size: 11px;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  details[open] summary::before {
    transform: rotate(90deg);
  }
  summary::-webkit-details-marker {
    display: none;
  }
  .toggle-keys {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 12px;
  }
  summary:hover {
    color: var(--text-muted);
  }
  /* Sections flow into as many ~280px columns as fit, and never split across columns. */
  .grid {
    column-width: 280px;
    column-gap: 32px;
  }
  section {
    break-inside: avoid;
    margin-bottom: 4px;
  }
  .dim {
    opacity: 0.6;
  }
  h3 {
    margin: 14px 0 8px;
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
</style>
