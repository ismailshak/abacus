# abacus

A local kanban UI over the [`bd` (beads)](https://github.com/steveyegge/beads) issue tracker. One Bun-compiled binary serves a Svelte SPA and a small Hono API.

## Prerequisites

[mise](https://mise.jdx.dev). `mise install` provides the pinned Bun (see `mise.toml`). Then `bun install`.

## Commands

| Command             | What it does                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`       | Bun API in watch mode (port 4747) plus the Vite dev server (http://localhost:5173, proxies `/api` and WebSockets to the API) |
| `bun run build`     | `vite build`, then `bun build --compile` into a single self-contained `dist/abacus`                                          |
| `bun run test`      | `bun test`                                                                                                                   |
| `bun run lint`      | ESLint, plus Prettier in check mode                                                                                          |
| `bun run format`    | Prettier, then `eslint --fix`                                                                                                |
| `bun run typecheck` | `tsc --noEmit` and `svelte-check`                                                                                            |
| `bun run check`     | lint, typecheck and tests                                                                                                    |

## Configuration

Local config lives outside the repo, in `~/.config/abacus/` (override the directory with the `ABACUS_CONFIG` env var):

- `config.json`: merged over the built-in defaults; a missing file is fine, an invalid one is a startup error. See `config.example.json` and `schemas/config.schema.json` (reference it via `$schema` for editor validation).
- `themes/<name>.json`: looked up here first, then among the built-in themes in `themes/` (embedded in the binary). Select one with `"theme": "<name>"`. See `schemas/theme.schema.json`.

`ABACUS_PORT` overrides the `port` setting. `beadsDir` is the directory holding the `.beads` database; a leading `~` is expanded. Objects merge over the defaults; arrays and `buckets.names` replace them.

## Theming

Pick a theme with `"theme": "<name>"` in `config.json` and restart. A theme file (`themes/<name>.json`, validated against `schemas/theme.schema.json`) has a `palette` of named colours, a `tokens` map and an optional `dark` map of token overrides. Token values may reference palette entries as `$name`.

At startup the server validates the theme, fills any token it does not define from the built-in `default` theme (logging a warning that names them) and serves the result as `/theme.css`: custom properties on `:root`, plus `color-scheme`. Dark values are emitted only where they differ from light. `colorScheme` in `config.json` is `system` (follow `prefers-color-scheme`), `light` or `dark`.

Token groups (every one is optional; see `themes/default.json` for the full list and defaults):

| Group                | Tokens                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Surfaces             | `surface`, `surface-sunken`, `surface-raised`, `surface-overlay`, `surface-side`, `surface-selected`                                                   |
| Chrome               | `chrome-bg`, `chrome-text`, `chrome-muted`, `chrome-border`                                                                                            |
| Text and lines       | `text`, `text-muted`, `text-subtle`, `text-on-accent`, `border`, `border-strong`, `card-hover-border`                                                  |
| Accent and state     | `accent`, `accent-hover`, `accent-line`, `accent-subtle`, `focus`, `danger-text`, `text-on-danger`, `toast-bg`, `toast-text`, `scrim`                  |
| Shadows              | `shadow-raised`, `shadow-drag`, `shadow-overlay`                                                                                                       |
| Priorities and lanes | `priority-0` to `priority-4`, `lane-backlog`, `lane-progress`, `lane-review`, `lane-done`, `lane-rule-width`                                           |
| Epic tags            | `epic-saturation`, `epic-lightness` (the hue comes from hashing the epic name), `epic-text-dark`, `epic-text-light` (whichever contrasts more is used) |
| Type                 | `font-ui`, `font-mono`, `font-label`, `label-transform`, `label-tracking`, `label-size`, `label-weight`, `title-weight`, `strong-weight`               |
| Shape and motion     | `radius`, `radius-card`, `radius-control`, `radius-pill`, `radius-tag`, `radius-dot`, `dur-fast`, `dur-med`, `ease-out`                                |

Custom tokens are allowed. Token and palette names must match `[A-Za-z][A-Za-z0-9-]*`, and values may not contain `; { } < >` or newlines.

Fonts go in the theme's `fonts` array. A string is an `@import` stylesheet URL. An object declares an `@font-face` with `family`, optional `weight`, `style` and `display`, and either `src` (an https URL) or `file` (a font file next to a theme in `~/.config/abacus/themes/`, served at `/theme-fonts/<file>`). `file` is for local themes only; a missing file logs a warning and the font stack falls back.

## Link rules and reminders

`links` in `config.json` turn a bead id or `external_ref` into a link to an item in another tracker (shown in the detail modal, opened with `gx` or `o`). Each rule has `from` (`id` or `external_ref`), `match` (a regex), `url` and optional `label` templates (`{1}`, `{2}` capture groups, `{1:upper}`, `{1:lower}`).

A rule can also carry `reminders`, keyed by lane key (`board.lanes[].key`). abacus never writes to the other tracker; it only reminds you. When a bead matching the rule moves into a configured lane and the server has confirmed the change (drag, keyboard move, status select, claim or close; not a rolled-back one), a reminder appears naming the external item and the status it should move to, with a link. It stays until dismissed, in a stack at the bottom right of the board and as a banner under the links in that bead's modal. There is one reminder per bead (a newer move replaces it). A lane with no entry, such as Backlog, gets none. Dismissed state is kept in `localStorage` (key `abacus.reminders`), so reminders survive a reload; if storage is blocked they live in memory only.

```json
{
  "from": "id",
  "match": "^jx-([a-z]+)(\\d+)$",
  "url": "https://tracker.example.com/browse/{1:upper}-{2}",
  "label": "{1:upper}-{2}",
  "reminders": {
    "progress": { "status": "Doing" },
    "review": { "status": "In review", "text": "{label} is in review: set it to {status}." },
    "done": { "status": "Done" }
  }
}
```

`status` is required (the external tracker's status name). `text` is optional and defaults to `Move {label} to {status} in the tracker.` Placeholders: `{label}` or `{key}` (the link label), `{status}`, `{lane}` (the lane's name), `{id}` (the bead id) and `{0}` to `{9}` (regex groups, with `:upper` or `:lower`). Startup fails with a message naming the key if a reminder key is not a lane key, `status` is missing, or `text` uses an unknown placeholder.

## Data layer API

The server loads every bead once (`bd list --all -n 0 --json` in `beadsDir`) and serves it from memory. Types are in `src/shared/types.ts`; pure validation and optimistic apply (reusable in the UI) are in `src/shared/mutations.ts`.

```
UI ──HTTP/WS──> app.ts ──> BeadStore (memory, serial queue) ──> BeadsBackend ──> bd CLI (BdCliBackend)
```

| Endpoint              | What it does                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `GET /api/beads`      | `{ version, beads }`; `503 { error }` while bd cannot be loaded                               |
| `GET /api/beads/:id`  | One bead, or `404 { error }`                                                                  |
| `GET /api/statuses`   | `{ statuses }` from `bd statuses` (built-in plus custom, e.g. `review`)                       |
| `POST /api/mutations` | One `Mutation` (plus optional `mutationId`); answers once bd has finished: `MutationResponse` |
| `WS /api/events`      | `ServerEvent`s: `snapshot` on connect, then `diff`, `settled` and `sync`                      |

Mutation ops: `status`, `priority`, `text` (title, description, design, acceptance_criteria, notes), `assignee`, `due`, `defer`, `bucket`, `labels`, `dep-add`, `dep-remove`, `delete`.

Flow of a mutation:

1. Validated against the in-memory graph. Rejections (`invalid` 400, `not_found` 404, `conflict` 409) apply nothing and send no events.
2. Applied in memory and broadcast as a `diff` with cause `optimistic`.
3. Run through bd in one serial queue. Success sends a `confirmed` diff (bd's own values, e.g. `updated_at`) and `settled ok`. Failure sends a `rollback` diff, then `settled` with the error (`claimed` or `blocked` 409, retry with `force`; `conflict` 409; `bd_failed` 502).

Status moves: `bd update --claim` only takes an `open` bead that is unassigned or already yours, so a move to `in_progress` from any other status first sets the status to `open` (reopening a closed bead), and a forced claim first clears the assignee. If a later step is refused, the earlier steps are undone in bd before the error is reported, and the store re-reads bd after every failed write. `bd close` refuses a bead with open blockers or children, or one assigned to someone else, unless forced (`blocked`).

`text` edits carry `base`, the value the edit started from. If bd's current value differs, the edit is a `conflict` and the error's `current` holds bd's bead.

Live refresh: the server watches `<beadsDir>/.beads` and reloads (debounced, coalesced, in the same queue) when the embedded Dolt manifest changes, falling back to `.beads/last-touched` for other backends. Changes are diffed per bead, so the reload after our own write is normally silent.

`ABACUS_BD` overrides the `bd` binary. `bun scripts/record-fixtures.ts` re-records `test/fixtures/bd-<version>/` from a synthetic scratch database after a bd upgrade. The integration test runs real bd in a temp database; set `ABACUS_SKIP_BD_TESTS=1` to skip it.

## Portability rule

Outside one entry file, `src/server/main.ts`, server code uses only web-standard APIs: no `Bun.*`, `bun:*` or `node:*`. Anything runtime-specific (files, env, home dir, static assets, spawning `bd`, file watching, WebSockets) goes through the `Runtime` interface in `src/server/runtime.ts`, which the entry implements and injects into `createApp`. Moving to Node is a one-file change. `test/portability.test.ts` and ESLint rules enforce it.

ESLint checks code quality only; Prettier owns formatting. `eslint-config-prettier` switches off every ESLint rule that overlaps with Prettier, and `bun run lint` runs its conflict checker. `bun run format` rewrites files with Prettier. The pre-commit hook (husky + lint-staged) runs only Prettier, on staged files.
