<!--
  One editable text field of a bead: the title, or a markdown section.
  Click, double-click or `e` starts editing. Cmd/Ctrl+Enter, Shift+Enter or clicking away saves, Esc
  cancels. Saves carry the value the edit started from, so a change made elsewhere shows
  up as a conflict (current value next to yours) instead of being overwritten.
-->
<script lang="ts">
  import { tooltip } from "../../lib/tooltip.svelte.ts";
  import { tick } from "svelte";
  import type { Bead, TextField } from "../../../shared/types.ts";
  import type { BeadActions } from "../../lib/bead-actions.svelte.ts";
  import { renderMarkdown } from "../../lib/markdown.ts";
  import { modalRequests } from "../../lib/modal.svelte.ts";
  import { FIELD_LABELS, isSaveKey, normalizeDraft } from "../../lib/text-edit.ts";

  interface Props {
    bead: Bead;
    field: TextField;
    actions: BeadActions;
    /** Bead ids that exist, so references in the text become links. */
    isBead: (id: string) => boolean;
    /** Called after an edit ends, so the modal can take focus back for its key commands. */
    done: () => void;
  }

  const { bead, field, actions, isBead, done }: Props = $props();
  const isTitle = $derived(field === "title");
  const label = $derived(FIELD_LABELS[field]);
  const value = $derived(bead[field]);
  const conflict = $derived(actions.conflictFor(bead.id, field));

  let editing = $state(false);
  let draft = $state("");
  /** The value the edit started from; sent as `base`. */
  let base = "";
  let input = $state<HTMLTextAreaElement>();

  function autosize(): void {
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight + 2}px`;
  }

  async function start(from: string = value, startBase: string = value): Promise<void> {
    if (editing) return;
    base = startBase;
    draft = from;
    editing = true;
    await tick();
    autosize();
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(input.value.length, input.value.length);
    input?.closest("section, .title-edit")?.scrollIntoView({ block: "nearest" });
  }

  function cancel(): void {
    if (!editing) return;
    editing = false;
    done();
  }

  function save(): void {
    if (!editing) return;
    const next = normalizeDraft(field, draft);
    editing = false;
    void actions.saveText(bead.id, field, next, base);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (isSaveKey(field, e)) {
      e.preventDefault();
      e.stopPropagation();
      save();
      done();
    }
  }

  /** Clicking away saves; switching to another app does not. */
  function onBlur(): void {
    setTimeout(() => {
      if (editing && document.hasFocus() && document.activeElement !== input) save();
    });
  }

  $effect(() => {
    const req = modalRequests.edit;
    if (req && req.id === bead.id && req.field === field) {
      modalRequests.edit = null;
      void start();
    }
  });

  const html = $derived(renderMarkdown(value, { isBead }));
</script>

{#snippet editor()}
  <textarea
    bind:this={input}
    bind:value={draft}
    class="editor"
    class:is-title={isTitle}
    rows={isTitle ? 1 : 4}
    aria-label={label}
    spellcheck="true"
    oninput={autosize}
    onkeydown={onKeydown}
    onblur={onBlur}></textarea>
  <div class="foot">
    {#if isTitle}
      <kbd>↵</kbd> or <kbd>⇧</kbd><kbd>↵</kbd> saves · <kbd>Esc</kbd> cancels
    {:else}
      Markdown · <kbd>⌘</kbd><kbd>↵</kbd> or <kbd>⇧</kbd><kbd>↵</kbd> saves · <kbd>Esc</kbd> cancels
    {/if}
  </div>
{/snippet}

{#snippet conflictBox(c: NonNullable<typeof conflict>)}
  <div class="conflict" role="alert">
    <strong>{label} was changed elsewhere</strong>
    <p>Your edit was not saved. Nothing has been overwritten.</p>
    <div class="versions">
      <div>
        <div class="label">Current</div>
        <pre>{c.theirs === "" ? "(empty)" : c.theirs}</pre>
      </div>
      <div>
        <div class="label">Yours</div>
        <pre>{c.mine === "" ? "(empty)" : c.mine}</pre>
      </div>
    </div>
    <div class="row">
      <button type="button" class="btn btn-primary" onclick={() => void actions.reapplyConflict(c)}>
        Re-apply mine
      </button>
      <button
        type="button"
        class="btn"
        onclick={() => {
          actions.discardConflict(c);
          void start(c.mine, bead[field]);
        }}>Edit mine</button
      >
      <button type="button" class="btn" onclick={() => actions.discardConflict(c)}>Discard mine</button>
    </div>
  </div>
{/snippet}

{#if isTitle}
  <div class="title-edit" class:is-editing={editing}>
    {#if editing}
      {@render editor()}
    {:else}
      <h1 id="bead-modal-title">
        <button
          type="button"
          class="title"
          onclick={() => void start()}
          use:tooltip={{ text: "Click to rename (e edits the description)", placement: "bottom" }}>{value}</button
        >
      </h1>
    {/if}
    {#if conflict}{@render conflictBox(conflict)}{/if}
  </div>
{:else}
  <section class="text-section" data-section={field}>
    <header>
      <h3 class="label">{label}</h3>
      {#if editing}
        <span class="muted">Markdown</span>
      {:else if value !== ""}
        <button type="button" class="ghost" onclick={() => void start()} aria-label="Edit {label.toLowerCase()}">
          Edit
        </button>
      {/if}
    </header>
    {#if editing}
      {@render editor()}
    {:else if value !== ""}
      <!-- svelte-ignore a11y_no_static_element_interactions (the Edit button and `e` are the keyboard routes) -->
      <div
        class="prose"
        ondblclick={() => void start()}
        use:tooltip={{ text: "Double-click to edit", command: field === "description" ? "card.edit" : undefined }}
      >
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html html}
      </div>
    {:else}
      <button type="button" class="add" onclick={() => void start()}>Add {label.toLowerCase()}…</button>
    {/if}
    {#if conflict}{@render conflictBox(conflict)}{/if}
  </section>
{/if}

<style>
  h1 {
    margin: 0 -6px 8px;
    font-size: 21px;
    line-height: 1.3;
    font-weight: var(--strong-weight);
  }
  .title {
    display: block;
    width: 100%;
    padding: 2px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    text-wrap: pretty;
    overflow-wrap: anywhere;
    cursor: text;
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .title:hover {
    background: var(--surface-sunken);
  }
  .title-edit {
    margin-bottom: 8px;
  }
  .text-section {
    margin-top: 22px;
  }
  .text-section:first-of-type {
    margin-top: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 22px;
    margin-bottom: 6px;
  }
  h3 {
    margin: 0;
  }
  .muted {
    font-size: 11.5px;
  }
  .ghost {
    margin-left: auto;
    padding: 2px 7px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    font-size: 12px;
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .text-section:hover .ghost,
  .ghost:focus-visible {
    opacity: 1;
  }
  .ghost:hover {
    color: var(--text);
    background: var(--surface-sunken);
  }
  .add {
    display: block;
    width: 100%;
    padding: 10px 12px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    font-size: 13px;
    text-align: left;
    cursor: text;
  }
  .add:hover {
    border-color: var(--text-subtle);
    color: var(--text-muted);
  }
  .editor {
    display: block;
    width: 100%;
    min-height: 100px;
    padding: 10px 12px;
    border: 1px solid var(--focus);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.6;
    resize: none;
    overflow: hidden;
  }
  .editor:focus {
    outline: none;
    box-shadow: 0 0 0 1px var(--focus);
  }
  .editor.is-title {
    min-height: 0;
    margin: 0 -7px;
    width: calc(100% + 14px);
    padding: 1px 6px;
    font-family: var(--font-ui);
    font-size: 21px;
    font-weight: var(--strong-weight);
    line-height: 1.3;
  }
  .foot {
    margin-top: 6px;
    font-size: 11.5px;
    color: var(--text-subtle);
  }
  .prose {
    font-size: 14px;
    line-height: 1.6;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .prose :global(p) {
    margin: 0 0 8px;
  }
  .prose :global(h4) {
    margin: 12px 0 6px;
    font-size: 14px;
    font-weight: var(--strong-weight);
  }
  .prose :global(ul),
  .prose :global(ol) {
    margin: 0 0 8px;
    padding-left: 20px;
  }
  .prose :global(li) {
    margin: 2px 0;
  }
  .prose :global(code) {
    padding: 1px 4px;
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    font-family: var(--font-mono);
    font-size: 0.88em;
  }
  .prose :global(pre) {
    margin: 0 0 8px;
    padding: 10px 12px;
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    overflow-x: auto;
  }
  .prose :global(pre code) {
    padding: 0;
    background: none;
  }
  .prose :global(blockquote) {
    margin: 0 0 8px;
    padding-left: 12px;
    border-left: 2px solid var(--border-strong);
    color: var(--text-muted);
  }
  .prose :global(a) {
    color: var(--text);
    text-decoration: underline;
    text-decoration-color: var(--accent-line);
    text-underline-offset: 2px;
  }
  .prose :global(.bref) {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 0.9em;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    text-underline-offset: 2px;
  }
  .prose :global(.bref:hover) {
    text-decoration-color: var(--accent-line);
  }
  .conflict {
    margin-top: 10px;
    padding: 12px;
    border: 1px solid var(--danger-text);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    font-size: 13px;
  }
  .conflict p {
    margin: 2px 0 10px;
    color: var(--text-muted);
  }
  .versions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 10px;
  }
  .versions pre {
    max-height: 180px;
    margin: 4px 0 0;
    padding: 8px 10px;
    overflow: auto;
    border-radius: var(--radius-control);
    background: var(--surface-sunken);
    font-family: var(--font-mono);
    font-size: 12px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
</style>
