# abacus

A local kanban board for [beads](https://github.com/steveyegge/beads) (`bd`), the git-friendly issue tracker. Point it at a directory with a `.beads` database and you get a keyboard-driven board, an epic tree, a needs-attention drawer and a dependency graph, all reading and writing through your own `bd`.

It runs on your machine only: one self-contained binary that serves the UI on `127.0.0.1`. There is also a macOS desktop app.

## Quick start

Install [`bd`](https://github.com/steveyegge/beads) and [Bun](https://bun.sh) 1.4.4 (pinned in `mise.toml`; `mise install` gives you it). Then, from a directory that holds a `.beads` database:

```sh
git clone https://github.com/ismailshak/abacus.git
cd abacus
bun install
bun run build                 # writes dist/abacus
cd ~/my-project
/path/to/abacus/dist/abacus
# abacus listening on http://127.0.0.1:4747 (config: /Users/you/.config/abacus)
# abacus ready http://127.0.0.1:4747
```

Open http://127.0.0.1:4747. Press `?` for every keyboard shortcut.

[Getting started](docs/getting-started.md) covers running abacus from anywhere, setting `me`, lanes and troubleshooting.

## Desktop app (macOS)

A native wrapper around the same server, for Apple silicon Macs. It needs `beadsDir` set; see [Desktop app](docs/getting-started.md#desktop-app).

```sh
bun run app:install           # builds Abacus.app and installs it to /Applications
```

## Documentation

| Doc                                        | For                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| [Getting started](docs/getting-started.md) | Setup, bd statuses, the desktop app, troubleshooting                       |
| [Using abacus](docs/using.md)              | The board, Big Picture, attention drawer, graph, conventions and shortcuts |
| [Configuration](docs/config.md)            | Every `config.json` key, link rules and hooks                              |
| [Themes](docs/theme.md)                    | Choosing, overriding and writing themes                                    |
| [Development](docs/development.md)         | Working on abacus: commands, tests, the desktop build                      |
| [Architecture](docs/architecture.md)       | How the server, bd and the UI fit together; the HTTP API                   |
