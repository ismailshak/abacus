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
- The server can also print `abacus notify {"title":…,"body":…}` (the daily [`digest`](docs/config.md#digest)), which the app shows as a macOS notification through tauri-plugin-notification. Clicking it shows the window and calls the page's `window.__abacusShowAttention()`, which opens the Big Picture with the drawer.
- `abacus://bead/<id>` opens that bead's modal. With the app running it shows the window and calls the page's `window.__abacusOpenBead(id)`; with the app closed it launches and loads the board with `?bead=<id>`. Either way the modal opens once the beads have loaded, through the same path as the browser's `?bead=` link, and an unknown ID only brings the app forward. macOS hands the scheme only to the bundled app (`bun run app:install`), not to `bun run app:dev`.
- Launched from the Dock or Finder, the app has launchd's bare environment (no Homebrew, no mise, none of your shell's exports) and starts in `/`. So before starting the server it asks your login shell (`$SHELL -l -i -c 'env -0'`, 5s timeout) for its environment and passes all of it on: bd, and hooks like a `#!/usr/bin/env node` script that reads a token from `~/.zshenv`, see what a terminal would. If the shell can't answer, the server gets the current PATH plus `/opt/homebrew/bin`, `/usr/local/bin` and the mise shims.
- As the app, `beadsDir` in `~/.config/abacus/config.json` must be absolute (or start with `~`), and the server checks that `<beadsDir>/.beads` exists and `bd --version` runs before it prints its ready line. Any of these failing shows the error window rather than an empty board. The browser build keeps its old behaviour: it starts anyway and the board shows the sync error.
- In `bun run app:dev` there's no sidecar: `tauri.dev.conf.json` drops it and enables the `vite-dev` capability, and the window loads Vite, which proxies to the dev server on 4747.
- The UI needs no changes yet; the first native feature adds `src/ui/lib/native.ts` as its only Tauri-aware module. The server knows nothing about Tauri. `bun run check` doesn't touch Rust.
- Capabilities and the app manifest are compiled in. After changing them, delete `src-tauri/gen/` and rebuild.
- The icon: `src-tauri/icons/favicon.svg` is the design (a two-rod abacus on the dark tile) and is inlined as the favicon in `src/ui/index.html`. `app-icon.svg` is the same glyph inset to the macOS icon grid, since `tauri icon` doesn't pad. Change all three together, then `bun run app:icon`.
- The bundle is ad-hoc signed (`signingIdentity: "-"`). A locally built app isn't quarantined, so it opens without notarization. If the Dock still shows an old icon after `app:install`, run `killall Dock`.

## Configuration

Local config lives in `~/.config/abacus/`.

- [Configuration](docs/config.md): `config.json`, link rules and hooks.
- [Themes](docs/theme.md): choosing, overriding and writing themes.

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
