# Architecture

```
            ┌──────────── one compiled binary (dist/abacus) ───────────┐
Browser ──HTTP/WS──> app.ts (Hono) ──> BeadStore ──> BeadsBackend ──> bd CLI ──> .beads
  │                                     memory,       BdCliBackend
Svelte SPA (embedded)                   serial queue
            └───────────────────────────────────────────────────────────┘
Desktop app: Tauri shell ──spawns──> the same server as a sidecar
```

| Path          | What lives there                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/server/` | The API, the bead store, the bd backend, config, themes, hooks and the digest. `main.ts` is the only Bun-specific file.                               |
| `src/shared/` | Types (`types.ts`), plus pure logic shared by the server and the UI: mutation validation and optimistic apply (`mutations.ts`), the graph, templates. |
| `src/ui/`     | The Svelte SPA.                                                                                                                                       |
| `src-tauri/`  | The macOS desktop shell.                                                                                                                              |
| `schemas/`    | JSON Schemas for `config.json` and themes. They are also used to validate both at startup.                                                            |
| `themes/`     | The built-in themes.                                                                                                                                  |

## Data layer

The server loads every bead once, with `bd list --all -n 0 --json` in `beadsDir`, and serves them from memory. All bd writes go through one serial queue.

### Live refresh

The server watches `<beadsDir>/.beads` and reloads when bd's embedded Dolt manifest changes. For other backends, it watches `.beads/last-touched` instead. Reloads are debounced and coalesced, and they run in the same queue as writes. Changes are diffed per bead, so the reload after our own write is normally silent.

### HTTP API

| Endpoint                       | What it does                                                                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/beads`               | `{ version, beads }`, or `503 { error }` while bd can't be loaded.                                                                                                                                                        |
| `GET /api/beads/:id`           | One bead, or `404 { error }`.                                                                                                                                                                                             |
| `GET /api/waiting`             | `{ since }`: when each waiting label (`attention.waitingPrefix`, `waiting:<name>` by default) was last added (bead ID → label → time), from `bd history --events`. Only open beads that carry such a label are looked up. |
| `GET /api/statuses`            | `{ statuses }` from `bd statuses`: the built-in ones plus any custom ones.                                                                                                                                                |
| `POST /api/mutations`          | One `Mutation`, plus an optional `mutationId`. Answers with a `MutationResponse` once bd has finished.                                                                                                                    |
| `POST /api/hooks/:runId/retry` | Re-runs a hook run exactly as it ran (the last 50 are kept). Answers `{ ok, runId }` at once; the result follows as a `hook` event with `retryOf`. `404 { error }` for an unknown run.                                    |
| `GET /api/themes`              | `{ themes: [{ name, label, source }], defaultTheme, defaultScheme }`.                                                                                                                                                     |
| `GET /api/config`              | `{ config }`: the whole merged config.                                                                                                                                                                                    |
| `PUT /api/config`              | Saves a change from Settings. It accepts only the keys Settings owns (`OWNED` in `src/server/settings.ts`), validates them and rewrites just those keys in `config.json`.                                                 |
| `POST /api/config/open`        | Opens `config.json` with the system opener (`open`, or `xdg-open` outside macOS).                                                                                                                                         |
| `POST /api/digest/test`        | Sends today's [digest](config.md#digest) now, without recording the day.                                                                                                                                                  |
| `GET /api/health`              | `{ ok, version, commit, … }`: build information.                                                                                                                                                                          |
| `GET /api/beads/:id/comments`  | `{ comments }` for a bead, from bd.                                                                                                                                                                                       |
| `WS /api/events`               | `ServerEvent`s: `snapshot` on connect, then `diff`, `settled`, `sync` and `hook` (a hook run's result).                                                                                                                   |

Mutation ops: `status`, `priority`, `text` (title, description, design, acceptance_criteria, notes), `assignee`, `due`, `defer`, `bucket`, `labels`, `dep-add`, `dep-remove`, `delete`.

### A mutation's life

1. **Validate.** It is checked against the in-memory graph. A rejection (`invalid` 400, `not_found` 404, `conflict` 409) applies nothing and sends no events.
2. **Apply optimistically.** It is applied in memory and broadcast as a `diff` with cause `optimistic`.
3. **Write to bd.** It runs through bd in the serial queue.
   - **Success** sends a `confirmed` diff with bd's own values (e.g. `updated_at`), then `settled ok`.
   - **Failure** sends a `rollback` diff, then `settled` with the error. The errors are `claimed` or `blocked` 409 (retry with `force`), `conflict` 409, and `bd_failed` 502.

`text` edits carry `base`, the value the edit started from. If bd's current value differs, the edit is a `conflict`, and the error's `current` holds bd's bead.

### Status moves

`bd update --claim` only takes an `open` bead that is unassigned or already yours, so abacus builds a move from several bd steps:

- **A move to `in_progress` from any other status** first sets the status to `open` (reopening a closed bead).
- **A forced claim** first clears the assignee.

With `allowOthersBeadStatusChanges: true`, an unforced move of a bead assigned to anyone but `me` works like this:

- **To `in_progress`:** a plain `bd update --status=in_progress`, which keeps their assignee. bd's own claim would refuse it.
- **To `closed`:** `bd close --force`. But if the board shows the bead with open blockers or open children, it is `bd update --status=closed` instead, which keeps bd's refusal for those. If that goes through, it sets no close reason.

An unset `me` counts every assignee as someone else.

If a later step is refused, the earlier steps are undone in bd before the error is reported, and the store re-reads bd after every failed write. `bd close` refuses a bead with open blockers or children, or one assigned to someone else, unless forced (`blocked`).

## Themes at runtime

At startup the server loads and validates the built-in and local themes. `/theme.css` serves the chosen theme's tokens as custom properties on `:root`, plus `color-scheme`. Dark values are emitted only where they differ from light.

The theme and the scheme each come from the first valid value in the [order theme.md describes](theme.md#choosing-a-theme). The browser's choice is the `abacus-theme` or `abacus-scheme` cookie, which the theme menu sets for a year on path `/` (choosing the default clears it).

## Portability rule

Outside one entry file, `src/server/main.ts`, server code uses only web-standard APIs: no `Bun.*`, `bun:*` or `node:*`. Anything runtime-specific goes through the `Runtime` interface in `src/server/runtime.ts`, which the entry implements and passes into `createApp`. That covers:

- files, env, the home directory and static assets;
- spawning `bd` and hook commands;
- file watching and WebSockets.

Moving to Node is therefore a one-file change. `test/portability.test.ts` and ESLint rules enforce this.

## Desktop shell

The Tauri shell runs the compiled server as a sidecar.

### Startup

1. **It gathers the environment.** Launched from the Dock or Finder, an app gets launchd's bare environment (no Homebrew, no mise, none of your shell's exports) and starts in `/`.
   - So the shell asks your login shell for its environment (`$SHELL -l -i -c 'env -0'`, 5s timeout) and passes all of it on. bd, and hooks such as a `#!/usr/bin/env node` script that reads a token from `~/.zshenv`, then see what a terminal would.
   - If the shell can't answer, the server gets the current `PATH` plus `/opt/homebrew/bin`, `/usr/local/bin` and the mise shims.
2. **It starts the server** on the fixed port 47318, with `ABACUS_SIDECAR=1`.
3. **The server checks its setup.** In sidecar mode, `beadsDir` must be absolute, `<beadsDir>/.beads` must exist, and `bd --version` must run.
   - Any failure exits before the ready line, and the shell shows the server's output in an error window. One example is `port 47318 is already in use`.
   - The browser build skips these checks and keeps retrying instead.
4. **It opens the window.** The shell waits for the `abacus ready` line, then opens a native window on `http://127.0.0.1:47318`. The window stays hidden until the page has loaded.

### Window and lifecycle

- **Cmd+W or the close button hides the window**, and the Dock icon shows it again.
- **Cmd+Q stops the server cleanly.** It sends the server SIGTERM, waits up to 3s for it to drain, then quits.
- **A second launch** focuses the running app.
- **The window's size and position** are remembered.
- **The server exits when its stdin closes**, so it doesn't outlive a crashed or force-quit app.

### Server to app

- **Notifications.** The server can print `abacus notify {"title":…,"body":…}` (the [digest](config.md#digest)). The shell shows it as a macOS notification. Clicking it shows the window and calls the page's `window.__abacusShowAttention()`. The last day a digest went out is kept in `$XDG_STATE_HOME/abacus/digest.json` (default `~/.local/state/abacus/digest.json`), so a relaunch doesn't send it twice.
- **Bead links.** For `abacus://bead/<id>`:
  - with the app running, the shell shows the window and calls `window.__abacusOpenBead(id)`;
  - with the app closed, it launches and loads the board with `?bead=<id>`.

  Either way, the bead modal opens once the beads have loaded. An unknown ID only brings the app forward.

The server knows nothing about Tauri. On the UI side, `src/ui/lib/native.ts` is the only Tauri-aware module.
