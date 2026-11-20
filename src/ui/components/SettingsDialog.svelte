<!--
  The settings dialog: the common config.json settings as a form (lib/settings.ts). Save writes only what
  changed (PUT /api/config); the server applies it live and tells every window. Cancel or Esc drops the
  edits. Mounted by Shell while ui.settingsOpen, so each opening starts from the running config.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { bucketsOf } from "../../shared/graph.ts";
  import { SCHEMES, type Scheme } from "../../shared/theme-choice.ts";
  import type { ApiError, DigestTestResponse, HealthResponse, SettingsResponse } from "../../shared/types.ts";
  import { copyText } from "../lib/clipboard.ts";
  import { getApp } from "../lib/context.ts";
  import { isNative } from "../lib/native.ts";
  import {
    addBucketRow,
    addStatusRow,
    formProblem,
    isEmptyUpdate,
    removeNameRow,
    settingsForm,
    settingsUpdate,
  } from "../lib/settings.ts";
  import { clearBrowserChoice, themeChoice, themeLabel } from "../lib/theme-choice.svelte.ts";
  import { showToast } from "../lib/toasts.svelte.ts";
  import { tooltip } from "../lib/tooltip.svelte.ts";
  import { ui } from "../lib/ui.svelte.ts";

  const { store, config, applyConfig } = getApp();

  let dialog = $state<HTMLDialogElement>();
  const bucketsInUse = [...new Set([...store.beads.values()].flatMap((b) => bucketsOf(b, config.buckets)))];
  const form = $state(settingsForm(config, store.statuses, bucketsInUse));
  const update = $derived(settingsUpdate(form, config));
  const dirty = $derived(!isEmptyUpdate(update));

  let saving = $state(false);
  /** The server's (or the form's) reason the last save failed, shown by the Save button. */
  let error = $state<string | null>(null);
  let testing = $state(false);
  let testResult = $state<{ ok: boolean; text: string } | null>(null);
  let openProblem = $state<string | null>(null);
  let build = $state<string | null>(null);

  const schemeLabel: Record<Scheme, string> = { system: "System", light: "Light", dark: "Dark" };

  onMount(() => {
    dialog?.showModal();
    // showModal() focuses the first field and rings it; keep focus on the dialog, as the help dialog does.
    dialog?.focus();
    void fetch("/api/health")
      .then((r) => (r.ok ? (r.json() as Promise<HealthResponse>) : null))
      .then((h) => (build = h?.build ?? null))
      .catch(() => undefined);
  });

  function close(): void {
    dialog?.close();
  }

  async function message(res: Response): Promise<string> {
    try {
      const body = (await res.json()) as { error?: ApiError };
      if (body.error) return body.error.message;
    } catch {
      // not JSON
    }
    return `HTTP ${res.status}`;
  }

  async function save(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    if (saving) return;
    if (!dirty) return close();
    error = formProblem(form, config);
    if (error !== null) return;
    saving = true;
    try {
      const res = await fetch("/api/config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(update),
      });
      if (!res.ok) {
        error = await message(res);
        return;
      }
      const body = (await res.json()) as SettingsResponse;
      applyConfig(body.config);
      close();
      if (body.restart.length > 0)
        showToast(`Saved. Restart Abacus for ${body.restart.join(", ")} to take effect.`, { ms: 8000 });
      else showToast("Settings saved", { ms: 1600 });
    } catch {
      error = "Couldn't reach the server; nothing was saved.";
    } finally {
      saving = false;
    }
  }

  async function sendTest(): Promise<void> {
    testing = true;
    testResult = null;
    try {
      const res = await fetch("/api/digest/test", { method: "POST" });
      if (!res.ok) testResult = { ok: false, text: await message(res) };
      else {
        const body = (await res.json()) as DigestTestResponse;
        testResult = { ok: true, text: `Sent “${body.title}”.` };
      }
    } catch {
      testResult = { ok: false, text: "Couldn't reach the server." };
    } finally {
      testing = false;
    }
  }

  async function openConfig(): Promise<void> {
    openProblem = null;
    try {
      const res = await fetch("/api/config/open", { method: "POST" });
      if (!res.ok) openProblem = await message(res);
    } catch {
      openProblem = "Couldn't reach the server.";
    }
  }

  async function copyBuild(): Promise<void> {
    if (build === null) return;
    showToast((await copyText(build)) ? `Copied ${build}` : "Couldn't copy", { ms: 1600 });
  }
</script>

{#snippet info(label: string, text: string)}
  <button type="button" class="info" aria-label="About {label}" use:tooltip={{ text, placement: "top" }}>
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 7.2v3.6" />
      <path d="M8 4.9v.01" />
    </svg>
  </button>
{/snippet}

<!-- The label cell of every row; its help, if any, is an info icon right after the label. -->
{#snippet lab(id: string, label: string, help?: string)}
  <div class="lab">
    <label for={id}>{label}</label>
    {#if help}{@render info(label, help)}{/if}
  </div>
{/snippet}

{#snippet toggle(id: string, label: string, checked: boolean, set: (v: boolean) => void, help?: string)}
  <div class="field">
    {@render lab(id, label, help)}
    <div class="value">
      <input {id} class="check" type="checkbox" {checked} onchange={(e) => set(e.currentTarget.checked)} />
    </div>
  </div>
{/snippet}

{#snippet remove(what: string, onclick: () => void)}
  <button type="button" class="x" aria-label={what} use:tooltip={{ text: what, placement: "top" }} {onclick}>
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  </button>
{/snippet}

<dialog
  class="settings"
  tabindex="-1"
  bind:this={dialog}
  onclose={() => (ui.settingsOpen = false)}
  aria-labelledby="settings-title"
>
  <form onsubmit={save}>
    <h2 id="settings-title" class="label">Settings</h2>

    <div class="body">
      <section>
        <h3 class="label">
          Appearance
          {@render info("Appearance", "Used in any browser that hasn't picked its own in the theme menu.")}
        </h3>
        <div class="field">
          {@render lab("set-theme", "Default theme")}
          <div class="value">
            <select id="set-theme" class="control" bind:value={form.theme}>
              {#each themeChoice.themes as t (t.name)}<option value={t.name}>{t.label}</option>{/each}
              {#if !themeChoice.themes.some((t) => t.name === form.theme)}
                <option value={form.theme}>{form.theme}</option>
              {/if}
            </select>
            {#if themeChoice.theme !== null}
              <p class="own">
                This browser uses {themeLabel(themeChoice.theme)}.
                <button type="button" class="linkish" onclick={() => clearBrowserChoice("theme")}>Use default</button>
              </p>
            {/if}
          </div>
        </div>
        <div class="field">
          {@render lab("set-scheme", "Default colour scheme")}
          <div class="value">
            <select id="set-scheme" class="control" bind:value={form.colorScheme}>
              {#each SCHEMES as s (s)}<option value={s}>{schemeLabel[s]}</option>{/each}
            </select>
            {#if themeChoice.scheme !== null}
              <p class="own">
                This browser uses {schemeLabel[themeChoice.scheme]}.
                <button type="button" class="linkish" onclick={() => clearBrowserChoice("scheme")}>Use default</button>
              </p>
            {/if}
          </div>
        </div>
      </section>

      <section>
        <h3 class="label">Board</h3>
        <div class="field">
          {@render lab(
            "set-me",
            "Your name",
            "Your assignee name; bd uses git config user.name when it assigns a bead to you. Your beads show as Me.",
          )}
          <div class="value">
            <input id="set-me" class="control" type="text" spellcheck="false" bind:value={form.me} />
          </div>
        </div>
        <div class="field">
          {@render lab("set-density", "Density")}
          <div class="value">
            <select id="set-density" class="control" bind:value={form.board.density}>
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>
        </div>
        <div class="field">
          {@render lab("set-done", "Done lane shows")}
          <div class="value inline">
            <input
              id="set-done"
              class="control num"
              type="number"
              min="0"
              step="1"
              bind:value={form.board.doneWindowDays}
            />
            <span>days</span>
          </div>
        </div>
        {@render toggle(
          "set-epic-cards",
          "Epics as cards",
          form.board.showEpicCards,
          (v) => (form.board.showEpicCards = v),
        )}
        {@render toggle(
          "set-epic-tags",
          "Epic tags on cards",
          form.board.showEpicTags,
          (v) => (form.board.showEpicTags = v),
        )}
        {@render toggle(
          "set-bucket-tags",
          "Bucket tags on cards",
          form.board.showBuckets,
          (v) => (form.board.showBuckets = v),
        )}
        {@render toggle(
          "set-refs",
          "External links on cards",
          form.board.showExternalRefs,
          (v) => (form.board.showExternalRefs = v),
        )}
        {@render toggle(
          "set-deferred",
          "Deferred beads",
          form.board.showDeferred,
          (v) => (form.board.showDeferred = v),
          "Show deferred beads in the backlog without toggling them on.",
        )}
        {@render toggle(
          "set-others",
          "Move other people's beads",
          form.allowOthersBeadStatusChanges,
          (v) => (form.allowOthersBeadStatusChanges = v),
          "Into In progress or Closed, keeping their assignee.",
        )}
      </section>

      <section>
        <h3 class="label">Big Picture</h3>
        <div class="field">
          {@render lab("set-soon", "Due soon")}
          <div class="value inline">
            <span>up to</span>
            <input
              id="set-soon"
              class="control num"
              type="number"
              min="0"
              step="1"
              bind:value={form.attention.dueSoonDays}
            />
            <span>days ahead</span>
          </div>
        </div>
        <div class="field">
          {@render lab("set-stale-active", "Stale in progress", "Counts beads in progress or review.")}
          <div class="value inline">
            <span>after</span>
            <input
              id="set-stale-active"
              class="control num"
              type="number"
              min="1"
              step="1"
              bind:value={form.attention.staleActiveDays}
            />
            <span>idle days</span>
          </div>
        </div>
        <div class="field">
          {@render lab("set-stale-open", "Stale open", "Counts beads that are open or blocked.")}
          <div class="value inline">
            <span>after</span>
            <input
              id="set-stale-open"
              class="control num"
              type="number"
              min="1"
              step="1"
              bind:value={form.attention.staleOpenDays}
            />
            <span>idle days</span>
          </div>
        </div>
        {@render toggle(
          "set-dock",
          "Overdue count on the Dock icon",
          form.attention.dockBadge,
          (v) => (form.attention.dockBadge = v),
          "Desktop app only.",
        )}
      </section>

      <section>
        <h3 class="label">Notifications</h3>
        {@render toggle(
          "set-digest",
          "Daily digest",
          form.digest.on,
          (v) => (form.digest.on = v),
          "A desktop notification of what's due, once a day.",
        )}
        {#if form.digest.on}
          <div class="field">
            {@render lab("set-at", "Time")}
            <div class="value">
              <input id="set-at" class="control time" type="time" bind:value={form.digest.at} />
            </div>
          </div>
          {@render toggle(
            "set-workdays",
            "Workdays only",
            form.digest.workdaysOnly,
            (v) => (form.digest.workdaysOnly = v),
            "Skips weekends; Friday's covers through Monday.",
          )}
          {@render toggle(
            "set-overdue",
            "List overdue beads too",
            form.digest.overdue,
            (v) => (form.digest.overdue = v),
          )}
        {/if}
        <div class="field">
          <div class="lab">
            <span class="plain">Test</span>
            {@render info("the test notification", "Sends the digest now, using the saved settings.")}
          </div>
          <div class="value test">
            <button type="button" class="btn" disabled={!isNative || testing} onclick={sendTest}>
              Send test notification
            </button>
            {#if !isNative}
              <span class="help">The test only works in the desktop app.</span>
            {:else if testResult}
              <span class:help={testResult.ok} class:error={!testResult.ok} role="status">{testResult.text}</span>
            {/if}
          </div>
        </div>
      </section>

      <section>
        <h3 class="label">
          Names
          {@render info("Names", "Leave a name empty to use the built-in one, or show the status or bucket as it is.")}
        </h3>
        <h4 class="label">Priorities</h4>
        <div class="names">
          {#each form.priorities.keys() as p (p)}
            <label for="set-p{p}" class="key">P{p}</label>
            <input id="set-p{p}" class="control" type="text" bind:value={form.priorities[p]} />
            <span></span>
          {/each}
        </div>
        <h4 class="label">Statuses</h4>
        <div class="names">
          {#each form.statusNames as row (row)}
            {#if row.added}
              <input
                class="control key-input"
                type="text"
                aria-label="Status key"
                placeholder="status"
                spellcheck="false"
                bind:value={row.status}
              />
              <input class="control" type="text" aria-label="Name for {row.status}" bind:value={row.name} />
            {:else}
              <label for="set-s-{row.status}" class="key">{row.status}</label>
              <input
                id="set-s-{row.status}"
                class="control"
                type="text"
                placeholder={row.status}
                bind:value={row.name}
              />
            {/if}
            {@render remove(row.known ? "Clear name" : "Remove", () => removeNameRow(form.statusNames, row))}
          {/each}
        </div>
        <button type="button" class="linkish add" onclick={() => addStatusRow(form)}>Add a status</button>
        <h4 class="label">Buckets</h4>
        <div class="names">
          {#each form.bucketNames as row (row)}
            {#if row.added}
              <input
                class="control key-input"
                type="text"
                aria-label="Bucket key"
                placeholder="bucket"
                spellcheck="false"
                bind:value={row.bucket}
              />
              <input class="control" type="text" aria-label="Name for {row.bucket}" bind:value={row.name} />
            {:else}
              <label for="set-b-{row.bucket}" class="key">{row.bucket}</label>
              <input
                id="set-b-{row.bucket}"
                class="control"
                type="text"
                placeholder={row.bucket}
                bind:value={row.name}
              />
            {/if}
            {@render remove(row.known ? "Clear name" : "Remove", () => removeNameRow(form.bucketNames, row))}
          {/each}
        </div>
        <button type="button" class="linkish add" onclick={() => addBucketRow(form, config)}>Add a bucket</button>
      </section>
    </div>

    <footer>
      <div class="file">
        <button type="button" class="linkish" onclick={openConfig}>Open config.json</button>
        {#if openProblem}<span class="error">{openProblem}</span>{/if}
        {#if build}
          <button type="button" class="build" title="Copy the build" onclick={copyBuild}>{build}</button>
        {/if}
      </div>
      <div class="actions">
        {#if error}<span class="error" role="alert">{error}</span>{/if}
        <button type="button" class="btn" onclick={close}>Cancel</button>
        <button type="submit" class="btn btn-primary" disabled={saving || !dirty}>Save</button>
      </div>
    </footer>
  </form>
</dialog>

<style>
  .settings:focus-visible {
    outline: none;
  }
  .settings {
    width: min(1040px, calc(100vw - 64px));
    max-height: calc(100vh - 64px);
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface-overlay);
    color: var(--text);
    box-shadow: var(--shadow-overlay);
  }
  .settings[open] {
    display: flex;
  }
  .settings::backdrop {
    background: var(--scrim);
  }
  form {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-height: 0;
  }
  h2 {
    margin: 0;
    padding: 20px 24px 4px;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 24px 8px;
    scrollbar-width: var(--scrollbar-width);
    scrollbar-color: var(--scrollbar-color);
    /* Sections flow into as many ~420px columns as fit, and never split across columns, as in the help dialog. */
    column-width: 420px;
    column-gap: 40px;
  }
  section {
    break-inside: avoid;
    padding: 4px 0 14px;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 14px 0 10px;
    color: var(--text-subtle);
  }
  h4 {
    margin: 12px 0 8px;
    color: var(--text-subtle);
    font-size: 11px;
  }
  .field {
    display: grid;
    grid-template-columns: 170px 1fr;
    gap: 12px;
    align-items: start;
    margin: 8px 0;
    font-size: 13px;
  }
  /* Every row is a 30px label cell and a control cell, so rows keep one height whatever the control. */
  .lab {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 30px;
    color: var(--text-muted);
  }
  .lab label,
  .plain {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .value {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-width: 0;
    min-height: 30px;
  }
  .inline {
    flex-direction: row;
    align-items: center;
    gap: 8px;
    color: var(--text-muted);
  }
  .help {
    color: var(--text-subtle);
    font-size: 12px;
  }
  .own {
    margin: 6px 0 0;
    color: var(--text-muted);
    font-size: 12px;
  }
  .control {
    height: 30px;
    width: 100%;
    min-width: 0;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text);
    font-size: 13px;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  .control:hover {
    border-color: var(--border-strong);
  }
  .control:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 0;
    border-color: transparent;
  }
  .num {
    width: 72px;
    flex: none;
  }
  .time {
    width: 120px;
  }
  .check {
    align-self: flex-start;
    width: 16px;
    height: 16px;
    margin: 7px 0;
    accent-color: var(--accent);
    cursor: var(--pointer);
  }
  .test {
    flex-direction: row;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .info,
  .x {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-subtle);
    cursor: var(--pointer);
  }
  .info {
    width: 16px;
    height: 16px;
  }
  .x {
    width: 24px;
    height: 24px;
  }
  .info svg {
    width: 14px;
    height: 14px;
  }
  .x svg {
    width: 12px;
    height: 12px;
  }
  .info:hover,
  .x:hover {
    color: var(--text);
  }
  .info:focus-visible,
  .x:focus-visible {
    outline: 2px solid var(--focus);
  }
  .add {
    display: block;
    margin: 8px 0 0;
  }
  .names {
    display: grid;
    grid-template-columns: 170px 1fr 24px;
    gap: 6px 12px;
    align-items: center;
    font-size: 13px;
  }
  .key-input {
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .key {
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 12px 24px 16px;
    border-top: 1px solid var(--border);
  }
  .file {
    display: flex;
    align-items: baseline;
    gap: 12px;
    min-width: 0;
    font-size: 12px;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .error {
    color: var(--danger-text);
    font-size: 12px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-control);
    background: var(--surface-raised);
    color: var(--text);
    font-family: var(--font-label);
    font-size: 12px;
    font-weight: var(--label-weight);
    letter-spacing: var(--label-tracking);
    text-transform: var(--label-transform);
    cursor: var(--pointer);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .btn:hover:not(:disabled) {
    border-color: var(--text-subtle);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .btn-primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--text-on-accent);
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
  }
  .linkish {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-muted);
    font-size: 12px;
    cursor: var(--pointer);
    text-decoration: underline;
    text-decoration-color: var(--border-strong);
    text-underline-offset: 2px;
  }
  .linkish:hover {
    color: var(--text);
    text-decoration-color: var(--accent-line);
  }
  .build {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-subtle);
    font-family: var(--font-mono);
    font-size: 11px;
    cursor: var(--pointer);
  }
  .build:hover {
    color: var(--text-muted);
  }
</style>
