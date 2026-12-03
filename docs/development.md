# Development

How abacus fits together is in [Architecture](architecture.md).

## Setup

[mise](https://mise.jdx.dev) pins the toolchain (`mise.toml`): Bun, plus the Rust toolchain the desktop app needs. Then install dependencies:

```sh
mise install
bun install                   # also installs the pre-commit hook
```

## Commands

| Command                 | What it does                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`           | The API in watch mode on port 4747, plus the Vite dev server on http://localhost:5173. Vite proxies `/api` and WebSockets to the API. |
| `bun run build`         | `vite build`, then `bun build --compile` into a single self-contained `dist/abacus`.                                                  |
| `bun run test`          | `bun test`.                                                                                                                           |
| `bun run test:bd`       | The integration test against real bd (slow, opt-in).                                                                                  |
| `bun run lint`          | ESLint, plus Prettier in check mode.                                                                                                  |
| `bun run format`        | Prettier, then `eslint --fix`.                                                                                                        |
| `bun run typecheck`     | `tsc --noEmit` and `svelte-check`.                                                                                                    |
| `bun run check`         | Lint, typecheck and tests. Run it before committing.                                                                                  |
| `bun run app:dev`       | The desktop app in dev: `bun run dev`, then a native window on Vite (5173).                                                           |
| `bun run build:sidecar` | `bun run build` for the desktop app: compiles `src-tauri/binaries/abacus-server-<target triple>`.                                     |
| `bun run app:build`     | Builds the sidecar, then `src-tauri/target.noindex/release/bundle/macos/Abacus.app`.                                                  |
| `bun run app:install`   | `app:build`, then replaces `/Applications/Abacus.app` with it. A running copy is quit first and reopened after.                       |
| `bun run app:icon`      | Regenerates the bundled icons in `src-tauri/icons/` from `app-icon.svg`.                                                              |

`bun run dev` reads your real `~/.config/abacus/config.json`. To use a scratch config instead, set `ABACUS_CONFIG=/some/dir`.

## Formatting and lint

- **Prettier owns formatting, and ESLint checks only code quality.** `eslint-config-prettier` switches off every ESLint rule that overlaps with Prettier, and `bun run lint` runs its conflict checker.
- **The pre-commit hook formats for you.** It runs husky and lint-staged, which run Prettier on staged files only.
- **Server code must stay portable.** ESLint enforces the [portability rule](architecture.md#portability-rule) for server code.

## Tests

- `bun test` covers the server, the shared modules and the UI's pure logic. It runs bd output recorded in `test/fixtures/bd-<version>/`, not real bd.
- `test/bd-integration.test.ts` runs real bd in a temporary database. It's slow, so it's opt-in: `bun run test:bd` (sets `ABACUS_BD_TESTS=1`).
- After a bd upgrade, `bun scripts/record-fixtures.ts` records a new `test/fixtures/bd-<version>/` from a synthetic scratch database.
- `ABACUS_BD` points the server, and the scripts, at a different `bd` binary.

## Desktop app

`src-tauri/` is a Tauri v2 shell with its own Cargo project. `bun run check` doesn't build or test Rust; run `cargo test` in `src-tauri/` for that. Only Apple silicon (`darwin-arm64`) has a sidecar target, in `scripts/build.ts`.

- **In `bun run app:dev` there's no sidecar.** `tauri.dev.conf.json` drops it and enables the `vite-dev` capability. The window loads Vite, which proxies to the dev server on 4747.
- **macOS sends `abacus://` links only to the bundled app** (`bun run app:install`), never to `app:dev`.
- **Capabilities and the app manifest are compiled in.** After changing them, delete `src-tauri/gen/` and rebuild.
- **The icon is three files, so change them together.** `src-tauri/icons/favicon.svg` is the design, and is inlined as the favicon in `src/ui/index.html`. `app-icon.svg` is the same glyph inset to the macOS icon grid, because `tauri icon` doesn't pad. Then run `bun run app:icon`.

How the shell runs the server is in [Architecture](architecture.md#desktop-shell).

## Adding a theme token

Adding a token must not change how existing themes look.

1. Add it to `TOKEN_DEFAULTS` in `src/server/token-defaults.ts`. The default reproduces how the element looked before, using tokens that have no default themselves.
2. Set it in every built-in theme, and in `dark` where it differs.
3. Use it as `var(--name)`, with no fallback in the component.
4. Add it to the token table in [Themes](theme.md#tokens).

Renaming or removing a token is a breaking change for user themes.
