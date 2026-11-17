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

## Portability rule

Outside one entry file, `src/server/main.ts`, server code uses only web-standard APIs: no `Bun.*`, `bun:*` or `node:*`. Anything runtime-specific (files, env, home dir, static assets, later spawning `bd`) goes through the `Runtime` interface in `src/server/runtime.ts`, which the entry implements and injects into `createApp`. Moving to Node is a one-file change. `test/portability.test.ts` and ESLint rules enforce it.

ESLint checks code quality only; Prettier owns formatting. `eslint-config-prettier` switches off every ESLint rule that overlaps with Prettier, and `bun run lint` runs its conflict checker. `bun run format` rewrites files with Prettier. The pre-commit hook (husky + lint-staged) runs only Prettier, on staged files.
