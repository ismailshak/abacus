# abacus

A local kanban board for [beads](https://github.com/steveyegge/beads) (`bd`). It's local-only and is one self-contained binary that serves the UI on `127.0.0.1`. There is also a macOS desktop app you can build.

## Quick start

Install [`bd`](https://github.com/steveyegge/beads) yourself. This project uses `mise` so you can run `mise install` to install the required tools to run/build the app (or read [mise.toml](./mise.toml) and install them yourself).

Once cloned, from the abacus dir:

### As a desktop app

```sh
bun install && bun run app:install
```

The app should be installed in your `Applications` folder on macOS.

### As a web UI (browser)

```sh
bun install && bun run build && ./dist/abacus
```

Open `http://127.0.0.1:4747`

[Getting started](docs/getting-started.md) covers running abacus from anywhere, setting `me`, lanes and troubleshooting.

## Documentation

| Doc                                        | For                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| [Getting started](docs/getting-started.md) | Setup, bd statuses, the desktop app, troubleshooting                       |
| [Using abacus](docs/using.md)              | The board, Big Picture, attention drawer, graph, conventions and shortcuts |
| [Configuration](docs/config.md)            | Every `config.json` key, link rules and hooks                              |
| [Themes](docs/theme.md)                    | Choosing, overriding and writing themes                                    |
| [Development](docs/development.md)         | Working on abacus: commands, tests, the desktop build                      |
| [Architecture](docs/architecture.md)       | How the server, bd and the UI fit together; the HTTP API                   |
