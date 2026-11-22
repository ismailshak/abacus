# abacus

A local kanban UI over the [`bd` (beads)](https://github.com/steveyegge/beads) issue tracker. One Bun-compiled binary serves a Svelte SPA and a small Hono API.

## Prerequisites

[mise](https://mise.jdx.dev). `mise install` provides the pinned Bun (see `mise.toml`). Then `bun install`.

## Commands

| Command                 | What it does                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`           | Bun API in watch mode (port 4747) plus the Vite dev server (http://localhost:5173, proxies `/api` and WebSockets to the API) |
| `bun run build`         | `vite build`, then `bun build --compile` into a single self-contained `dist/abacus`                                          |
| `bun run test`          | `bun test`                                                                                                                   |
| `bun run lint`          | ESLint, plus Prettier in check mode                                                                                          |
| `bun run format`        | Prettier, then `eslint --fix`                                                                                                |
| `bun run typecheck`     | `tsc --noEmit` and `svelte-check`                                                                                            |
| `bun run check`         | lint, typecheck and tests                                                                                                    |
| `bun run build:sidecar` | `bun run build` for the desktop app: compiles `src-tauri/binaries/abacus-server-<target triple>`                             |
| `bun run app:dev`       | The desktop app in dev: `bun run dev`, then a native window on Vite (5173). Needs Rust (`mise install`)                      |
| `bun run app:build`     | Builds the sidecar, then `src-tauri/target.noindex/release/bundle/macos/Abacus.app`                                          |
| `bun run app:install`   | `app:build`, then replaces `/Applications/Abacus.app` with it (quitting and reopening a running copy)                        |
| `bun run app:icon`      | Regenerates the bundled icons in `src-tauri/icons/` from `app-icon.svg`                                                      |

## Desktop app

`src-tauri/` is a Tauri v2 shell (its own Cargo project; mise pins the Rust it needs). It runs the compiled server as a sidecar on the fixed port 47318 with `ABACUS_SIDECAR=1`, waits for the `abacus ready` line, then opens a native window on `http://127.0.0.1:47318`. The window stays hidden until the page has loaded. If the server exits, an error window shows its output (e.g. `port 47318 is already in use`).

- Cmd+W or the close button hides the window; the Dock icon shows it again. Cmd+Q sends the server SIGTERM, waits up to 3s for it to drain, then quits. A second launch focuses the running app. The window's size and position are remembered.
- The server exits when its stdin closes, so it doesn't outlive a crashed or force-quit app.
- The server can also print `abacus notify {"title":…,"body":…}` (the daily `digest`, see Configuration), which the app shows as a macOS notification through tauri-plugin-notification. Clicking it shows the window and calls the page's `window.__abacusShowAttention()`, which opens the Big Picture with the drawer.
- Launched from the Dock or Finder, the app has launchd's bare environment (no Homebrew, no mise, none of your shell's exports) and starts in `/`. So before starting the server it asks your login shell (`$SHELL -l -i -c 'env -0'`, 5s timeout) for its environment and passes all of it on: bd, and hooks like a `#!/usr/bin/env node` script that reads a token from `~/.zshenv`, see what a terminal would. If the shell can't answer, the server gets the current PATH plus `/opt/homebrew/bin`, `/usr/local/bin` and the mise shims.
- As the app, `beadsDir` in `~/.config/abacus/config.json` must be absolute (or start with `~`), and the server checks that `<beadsDir>/.beads` exists and `bd --version` runs before it prints its ready line. Any of these failing shows the error window rather than an empty board. The browser build keeps its old behaviour: it starts anyway and the board shows the sync error.
- In `bun run app:dev` there's no sidecar: `tauri.dev.conf.json` drops it and enables the `vite-dev` capability, and the window loads Vite, which proxies to the dev server on 4747.
- The UI needs no changes yet; the first native feature adds `src/ui/lib/native.ts` as its only Tauri-aware module. The server knows nothing about Tauri. `bun run check` doesn't touch Rust.
- Capabilities and the app manifest are compiled in. After changing them, delete `src-tauri/gen/` and rebuild.
- The icon: `src-tauri/icons/favicon.svg` is the design (a two-rod abacus on the dark tile) and is inlined as the favicon in `src/ui/index.html`. `app-icon.svg` is the same glyph inset to the macOS icon grid, since `tauri icon` doesn't pad. Change all three together, then `bun run app:icon`.
- The bundle is ad-hoc signed (`signingIdentity: "-"`). A locally built app isn't quarantined, so it opens without notarization. If the Dock still shows an old icon after `app:install`, run `killall Dock`.

## Configuration

Local config lives outside the repo, in `~/.config/abacus/` (override the directory with the `ABACUS_CONFIG` env var):

- `config.json`: merged over the built-in defaults; a missing file is fine, an invalid one is a startup error. See `config.example.json` and `schemas/config.schema.json` (reference it via `$schema` for editor validation).
- `themes/<name>.json`: looked up here first, then among the built-in themes in `themes/` (embedded in the binary). Every theme there is offered in the theme switcher; `"theme": "<name>"` sets the default. See `schemas/theme.schema.json`.

`ABACUS_PORT` overrides the `port` setting. `allowOthersBeadStatusChanges` (default `false`) lets you move a bead assigned to someone else into any lane, In Progress and Done included, and it stays assigned to them; off, bd refuses those two moves until you take the bead over or close it anyway (see Status moves below). `beadsDir` is the directory holding the `.beads` database; a leading `~` is expanded. `attention` sets the needs-attention drawer: `dueSoonDays` (7), `staleActiveDays` (7, for in_progress and review) and `staleOpenDays` (30, for other open beads), in calendar days, plus `dockBadge` (`true`), which shows the overdue count on the desktop app's Dock icon. Objects merge over the defaults; arrays and `buckets.names` replace them.

`digest` turns on a daily notification in the desktop app; without the key there is none. `"digest": { "at": "16:30", "workdaysOnly": true, "overdue": true }` fires at 16:30 local time with the not-closed beads due after today up to tomorrow, then the overdue ones on a second line. `workdaysOnly` (default `true`) covers the next workday instead of tomorrow, so Friday's lists Saturday through Monday, and sends nothing on weekends; `false` covers tomorrow every day. `"overdue": false` (default `true`) leaves the overdue line out. A day with nothing to list sends nothing. The server checks the clock about once a minute while the app runs (closing the window only hides it), so if the app wasn't running or the laptop was asleep at `at`, the digest fires on the next launch or wake that day; a missed earlier day is skipped. The last day it fired is kept in `$XDG_STATE_HOME/abacus/digest.json` (default `~/.local/state/abacus/digest.json`), so a relaunch doesn't send it twice. Clicking the notification opens the window on the Big Picture with the needs-attention drawer open. The server sends it by printing `abacus notify {"title":…,"body":…}` on stdout, which the app shows; the browser build has no way to show it and logs the digest instead.

`buckets` groups beads. With `"from": "label"` (the default) a bucket is a label starting with `buckets.prefix` (default `b-`); a `prefix` of `""` means no bucket labels. With `"from": "id"` the bucket is capture group 1 of `buckets.match` tested against the bead id; the default `^(.+)-[^-]+$` takes everything before the last hyphen, as bd does (`home-lab-1` is `home-lab`, `transit-P4_1.2` is `transit`), and an id that doesn't match has no bucket. `buckets.names` maps the bucket key (the label, or the id group) to a display name. Buckets from the id, or with an empty prefix, are read-only in abacus: the modal shows the bucket as text, and every label counts as an ordinary label. A `match` that doesn't compile or has no capture group is a startup error.

## Theming

`"theme": "<name>"` in `config.json` sets the default theme, and `colorScheme` the default colour scheme. Each browser can pick its own from the theme switcher (the palette button in the top bar, or `t`; `T` cycles light, dark and system and briefly names the result, with System showing which side it resolved to), with no restart. A theme file (`themes/<name>.json`, validated against `schemas/theme.schema.json`) has a `palette` of named colours, a `tokens` map and an optional `dark` map of token overrides. Token values may reference palette entries as `$name`. The built-in theme is called `abacus` (shown as Abacus); `"theme": "default"` and a browser cookie that still says `default` are accepted as aliases for it, so a `themes/default.json` of your own no longer overrides the built-in (it is offered as a theme named `default`, and `abacus.json` is what overrides it now). "Default" only ever means the theme or scheme set in `config.json`; "this browser" means the choice made in the theme switcher, and picking the theme marked default there clears that choice (as does **Use default** in the settings modal).

At startup the server finds every theme (the built-ins plus each `*.json` in `~/.config/abacus/themes/`; a local theme replaces a built-in of the same name) and validates them. A local theme that fails to load is skipped with a warning, but the configured default must load or startup fails. The server fills any token a theme does not define from the built-in `abacus` theme (logging a warning that names them) and serves the result as `/theme.css`: custom properties on `:root`, plus `color-scheme`. Dark values are emitted only where they differ from light. The `colorScheme` values are `system` (follow `prefers-color-scheme`), `light` or `dark`.

The switcher keeps the choice in the `abacus-theme` and `abacus-scheme` cookies (path `/`, one year; choosing the config default clears the cookie). `/theme.css` picks the theme and the scheme each from, in order, the `?theme=` and `?scheme=` query parameters, the cookies, then the config; an unknown or invalid value falls through to the next source. `GET /api/themes` lists the available themes (`{ themes: [{ name, label, source }], defaultTheme, defaultScheme }`).

Token groups (every one is optional; see `themes/abacus.json` for the full list and defaults):

| Group                | Tokens                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Surfaces             | `surface`, `surface-sunken`, `surface-raised`, `surface-overlay`, `surface-side`, `surface-selected`                                                   |
| Chrome               | `chrome-bg`, `chrome-text`, `chrome-muted`, `chrome-border`                                                                                            |
| Text and lines       | `text`, `text-muted`, `text-subtle`, `text-on-accent`, `border`, `border-strong`, `card-hover-border`                                                  |
| Accent and state     | `accent`, `accent-hover`, `accent-line`, `accent-subtle`, `focus`, `danger-text`, `warning-text`, `text-on-danger`, `toast-bg`, `toast-text`, `scrim`  |
| Shadows              | `shadow-raised`, `shadow-drag`, `shadow-overlay`                                                                                                       |
| Priorities and lanes | `priority-0` to `priority-4`, `lane-backlog`, `lane-progress`, `lane-review`, `lane-done`, `lane-rule-width`                                           |
| Epic tags            | `epic-saturation`, `epic-lightness` (the hue comes from hashing the epic name), `epic-text-dark`, `epic-text-light` (whichever contrasts more is used) |
| Type                 | `font-ui`, `font-mono`, `font-label`, `label-transform`, `label-tracking`, `label-size`, `label-weight`, `title-weight`, `strong-weight`               |
| Dependency links     | `rel-blocker`, `rel-blocked`, `rel-related` (colours of the graph's links)                                                                             |
| Shape and motion     | `radius`, `radius-card`, `radius-control`, `radius-pill`, `radius-tag`, `radius-dot`, `dur-fast`, `dur-med`, `ease-out`                                |

`font-prose` is optional and not in `abacus`: the font of a bead's text in the modal, falling back to `font-ui`. Set it to keep that text in a proportional face when the UI font is monospaced.

`tip-title-text`, `tip-label-text` and `tip-id-text` are optional colours for a tooltip's title, labels and bead ids. They fall back to `toast-text`, dimmed for labels and ids.

Custom tokens are allowed. Token and palette names must match `[A-Za-z][A-Za-z0-9-]*`, and values may not contain `; { } < >` or newlines.

Fonts go in the theme's `fonts` array. A string is an `@import` stylesheet URL. An object declares an `@font-face` with `family`, optional `weight`, `style` and `display`, and either `src` (an https URL) or `file` (a font file next to a theme in `~/.config/abacus/themes/`, served at `/theme-fonts/<theme>/<file>`). `file` is for local themes only; a missing file logs a warning and the font stack falls back.

## Link rules

`links` in `config.json` turn a bead id, `external_ref` or bd metadata into links to items elsewhere (listed in the detail modal; the first opens with `gx` or `o`). Each rule has `from` (`id`, `external_ref` or `metadata.<key>`), `match` (a regex), `url` and optional `label` templates (`{1}`, `{2}` capture groups, `{1:upper}`, `{1:lower}`).

A `metadata.<key>` rule reads that key of the bead's bd metadata (`bd update <id> --metadata '{"<key>": …}'`). A string is tested like `external_ref`; an array is tested element by element, so one rule can give several links. Add `card` to such a rule to mark cards that have links from it: an icon at the end of the title, with a count when there are several, which opens the one link or a popover listing them. `card.icon` is `link` (default) or `pull-request`, and `card.name` words the tooltip (`"PR"` gives "2 PRs"). Rules with the same `from` share one marker. Hooks don't accept `metadata.<key>`: a hook runs one command from one match.

```json
{
  "from": "metadata.links",
  "match": "^https://code\\.example\\.com/([^/]+)/pull/(\\d+)$",
  "url": "{0}",
  "label": "{1}#{2}",
  "card": { "icon": "pull-request", "name": "PR" }
}
```

```json
{
  "from": "id",
  "match": "^trk-([a-z]+)(\\d+)$",
  "url": "https://tracker.example.com/browse/{1:upper}-{2}",
  "label": "{1:upper}-{2}"
}
```

## Hooks

`hooks` in `config.json` (default `[]`) run a local command when a bead's status changes, so you can keep another tracker in step from your own config. abacus knows nothing about any tracker: the command is yours (a script, a CLI) and nothing tracker-specific lives in this repo.

```json
{
  "hooks": [
    {
      "name": "Sync tracker",
      "event": "status-change",
      "match": "^trk-([a-z]+)(\\d+)$",
      "toLane": ["progress", "review", "done"],
      "command": ["~/bin/sync-tracker", "{1:upper}-{2}", "{laneName}"],
      "timeoutMs": 30000
    }
  ]
}
```

| Key          | Meaning                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `name`       | Optional. Shown in toasts. Default `hooks[<index>]`.                                                             |
| `event`      | Required. `status-change` (the only event so far).                                                               |
| `from`       | Optional, `id` (default) or `external_ref`: the field `match` tests, as in link rules.                           |
| `match`      | Optional regex on that field. A bead that does not match skips the hook; omitted, every bead matches.            |
| `fromLane`   | Optional lane keys (`board.lanes[].key`); the old lane must be one of them.                                      |
| `toLane`     | Optional lane keys; the new lane must be one of them.                                                            |
| `fromStatus` | Optional bd statuses; the old status must be one of them.                                                        |
| `toStatus`   | Optional bd statuses; the new status must be one of them.                                                        |
| `command`    | Required argv array (at least one element), run without a shell. A leading `~` in the first element is expanded. |
| `timeoutMs`  | Optional integer >= 1, default 30000. The command is killed after this long.                                     |

Every filter given must match. A bead's lane is the first lane whose `statuses` contains its status; a status in no lane has no lane (`lane` is empty, and lane filters do not match it).

**When they fire.** Only for status changes made through abacus (`POST /api/mutations`, op `status`: drag, keyboard move, status select, claim, close, reopen), and only once bd has confirmed the write and the status really changed. A refused or rolled-back change fires nothing. Changes made outside abacus, such as `bd update` on the CLI or another tool, do not fire hooks even though the board shows them after a refresh.

**Placeholders** in each `command` element: `{id}`, `{title}`, `{status}` (new), `{fromStatus}`, `{lane}` and `{fromLane}` (lane keys), `{laneName}` and `{fromLaneName}` (lane display names), and `{0}` to `{9}` (regex groups of `match`, with `:upper` or `:lower`). The command is never passed through a shell, so a title such as `$(rm -rf ~)` arrives as plain text. Startup fails with a message naming the key (for example `hooks[0].toLane[1] "revew" is not a lane key (lanes: backlog, progress, review, done)`) if `match` is not a valid regex, a lane key does not exist, a placeholder is unknown, or a `{0}`..`{9}` placeholder is used without a `match`.

**What the command gets.** Working directory: the config directory. Environment: the server's, plus `ABACUS_EVENT`, `ABACUS_BEAD_ID`, `ABACUS_STATUS`, `ABACUS_FROM_STATUS`, `ABACUS_LANE` and `ABACUS_FROM_LANE` (lane keys, empty for no lane). Stdin: the event as JSON.

```json
{
  "event": "status-change",
  "id": "trk-abc1",
  "from": { "status": "open", "lane": "backlog" },
  "to": { "status": "in_progress", "lane": "progress" },
  "bead": { "id": "trk-abc1", "title": "...", "status": "in_progress", "...": "the confirmed bead" },
  "groups": ["trk-abc1", "abc", "1"]
}
```

`groups` is the regex match (empty without a `match`).

**Ordering.** Hooks run off the bd write queue, so a slow hook never delays a board write. They have their own serial queue: all matching hooks for one change run in config order, one at a time, and two quick moves of the same bead reach your tracker in the order they were made.

**Failures.** A non-zero exit, a timeout (killed) or a program that cannot be started is a failure. It never rolls back or changes the bead. The UI shows a toast that stays until dismissed with the hook name, bead id, exit code or "timed out", the end of stderr (about 2 KB) and Retry and Dismiss buttons; failures are also logged by the server. Retry re-runs the exact same command, environment and stdin; if it succeeds the toast clears, and if it fails the toast is replaced. A success shows a short note that clears itself; if the command printed anything to stdout, the note also shows its last non-empty line (up to 200 characters), so a hook can say what it did, for example `PROJ-12: To Do -> In Progress` or `PROJ-12 already Done, nothing to do`.

## Data layer API

The server loads every bead once (`bd list --all -n 0 --json` in `beadsDir`) and serves it from memory. Types are in `src/shared/types.ts`; pure validation and optimistic apply (reusable in the UI) are in `src/shared/mutations.ts`.

```
UI ──HTTP/WS──> app.ts ──> BeadStore (memory, serial queue) ──> BeadsBackend ──> bd CLI (BdCliBackend)
```

| Endpoint                       | What it does                                                                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/beads`               | `{ version, beads }`; `503 { error }` while bd cannot be loaded                                                                                                              |
| `GET /api/beads/:id`           | One bead, or `404 { error }`                                                                                                                                                 |
| `GET /api/waiting`             | `{ since }`: when each `waiting:<name>` label was last added (bead id -> label -> time), from `bd history --events`; only open beads that carry such a label are looked up   |
| `GET /api/statuses`            | `{ statuses }` from `bd statuses` (built-in plus custom, e.g. `review`)                                                                                                      |
| `POST /api/mutations`          | One `Mutation` (plus optional `mutationId`); answers once bd has finished: `MutationResponse`                                                                                |
| `POST /api/hooks/:runId/retry` | Re-run a hook run exactly as it ran (the last 50 are kept); `{ ok, runId }` at once, the result follows as a `hook` event with `retryOf`; `404 { error }` for an unknown run |
| `WS /api/events`               | `ServerEvent`s: `snapshot` on connect, then `diff`, `settled`, `sync` and `hook` (a hook run's result)                                                                       |

Mutation ops: `status`, `priority`, `text` (title, description, design, acceptance_criteria, notes), `assignee`, `due`, `defer`, `bucket`, `labels`, `dep-add`, `dep-remove`, `delete`.

Flow of a mutation:

1. Validated against the in-memory graph. Rejections (`invalid` 400, `not_found` 404, `conflict` 409) apply nothing and send no events.
2. Applied in memory and broadcast as a `diff` with cause `optimistic`.
3. Run through bd in one serial queue. Success sends a `confirmed` diff (bd's own values, e.g. `updated_at`) and `settled ok`. Failure sends a `rollback` diff, then `settled` with the error (`claimed` or `blocked` 409, retry with `force`; `conflict` 409; `bd_failed` 502).

Status moves: `bd update --claim` only takes an `open` bead that is unassigned or already yours, so a move to `in_progress` from any other status first sets the status to `open` (reopening a closed bead), and a forced claim first clears the assignee. With `allowOthersBeadStatusChanges: true` in config, an unforced move to `in_progress` of a bead assigned to anyone but `me` is a plain `bd update --status=in_progress` that keeps their assignee (bd's own claim would refuse it); and an unforced close of such a bead is `bd close --force`, unless the board shows it with open blockers or open children: then it is `bd update --status=closed`, which keeps bd's refusal for those (and, if it goes through, sets no close reason). An unset `me` counts every assignee as someone else. If a later step is refused, the earlier steps are undone in bd before the error is reported, and the store re-reads bd after every failed write. `bd close` refuses a bead with open blockers or children, or one assigned to someone else, unless forced (`blocked`).

`text` edits carry `base`, the value the edit started from. If bd's current value differs, the edit is a `conflict` and the error's `current` holds bd's bead.

Live refresh: the server watches `<beadsDir>/.beads` and reloads (debounced, coalesced, in the same queue) when the embedded Dolt manifest changes, falling back to `.beads/last-touched` for other backends. Changes are diffed per bead, so the reload after our own write is normally silent.

`ABACUS_BD` overrides the `bd` binary. `bun scripts/record-fixtures.ts` re-records `test/fixtures/bd-<version>/` from a synthetic scratch database after a bd upgrade. The integration test (`test/bd-integration.test.ts`) runs real bd in a temp database. It is slow, so it is opt-in: `bun run test:bd` (sets `ABACUS_BD_TESTS=1`).

## Portability rule

Outside one entry file, `src/server/main.ts`, server code uses only web-standard APIs: no `Bun.*`, `bun:*` or `node:*`. Anything runtime-specific (files, env, home dir, static assets, spawning `bd` and hook commands, file watching, WebSockets) goes through the `Runtime` interface in `src/server/runtime.ts`, which the entry implements and injects into `createApp`. Moving to Node is a one-file change. `test/portability.test.ts` and ESLint rules enforce it.

ESLint checks code quality only; Prettier owns formatting. `eslint-config-prettier` switches off every ESLint rule that overlaps with Prettier, and `bun run lint` runs its conflict checker. `bun run format` rewrites files with Prettier. The pre-commit hook (husky + lint-staged) runs only Prettier, on staged files.
