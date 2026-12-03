# Getting started

```
your project/                 ~/.config/abacus/
└── .beads/   <── bd ──┐      ├── config.json     (optional; settings you change)
                       │      └── themes/         (optional; your own themes)
                abacus server ──── http://127.0.0.1:4747 ──── browser or desktop app
```

abacus never touches `.beads` itself. Every read and write is a `bd` command run in `beadsDir`, so the board follows whatever bd does, and a change made with `bd` on the command line shows up on the board within a moment.

## 1. Install bd and make a database

Install [`bd`](https://github.com/steveyegge/beads) so it's on your `PATH`, and check it runs:

```sh
bd --version        # abacus is tested with bd 1.3.4
cd ~/my-project
bd init             # skip if the project already has .beads
bd create "My first bead"
```

If `bd` lives somewhere unusual, set `ABACUS_BD=/path/to/bd` when starting abacus.

## 2. Build and run abacus

You need [Bun](https://bun.sh) 1.4.4 (pinned in `mise.toml`; `mise install` provides it).

```sh
git clone https://github.com/ismailshak/abacus.git
cd abacus
bun install
bun run build                 # writes dist/abacus
```

Run it from the directory that holds `.beads` and open http://127.0.0.1:4747:

```sh
cd ~/my-project
/path/to/abacus/dist/abacus
```

To run it from anywhere, copy `dist/abacus` onto your `PATH` and set `beadsDir` in `~/.config/abacus/config.json`. It's the directory that contains `.beads`, not `.beads` itself:

```json
{ "beadsDir": "~/my-project" }
```

The config file is optional; settings you change in the app (`,`) are written to it. Everything else is in [Configuration](config.md).

## 3. Tell abacus who you are

Set `me` to the name bd assigns when you claim a bead: by default your git `user.name`. Set it in Settings or `config.json`.

- Your own beads show no assignee tag; everyone else's do.
- The assignee filter pins "Me" first, and the assignee picker offers your name.
- Left empty, every assigned bead counts as someone else's.

## 4. Lanes and bd statuses

The board has three lanes by default: Backlog, In Progress and Done (see [Lanes](config.md#lanes)). A lane can use any status bd knows, including custom ones. To add a Review lane, first teach bd the status:

```sh
bd config set status.custom "review:wip"
bd statuses                     # review should now be listed
```

Then list your lanes in `config.json` (the array replaces the default one, so include them all) and restart abacus:

```json
{
  "board": {
    "lanes": [
      {
        "key": "backlog",
        "name": "Backlog",
        "statuses": ["open", "deferred", "blocked"],
        "write": "open",
        "sort": "priority"
      },
      {
        "key": "progress",
        "name": "In Progress",
        "statuses": ["in_progress"],
        "write": "in_progress",
        "sort": "started"
      },
      { "key": "review", "name": "Review", "statuses": ["review"], "write": "review", "sort": "priority" },
      { "key": "done", "name": "Done", "statuses": ["closed"], "write": "closed", "sort": "recent" }
    ]
  }
}
```

abacus doesn't check lanes against bd. A lane whose `write` status bd doesn't have still shows, but dropping a card on it fails with `unknown status "…"`.

## Desktop app

The macOS app runs the same server in the background and shows it in a native window. It builds on Apple silicon Macs only.

```sh
mise install                # Bun and the Rust toolchain the app needs
bun install
bun run app:install         # builds Abacus.app and copies it to /Applications
```

The app adds:

- a Dock icon with a count of overdue beads (`attention.dockBadge`);
- an optional daily notification of what's due (see [Digest](config.md#digest));
- `abacus://bead/<id>` links that open the bead modal, launching the app if needed.

Things that differ from the browser build:

- **`beadsDir` is required and must be absolute** (or start with `~`). The app starts in `/`, not in your project.
- **Port 47318.** The app ignores `port`, so it can run alongside a browser build on 4747.
- **It checks bd before showing the board.** If `.beads` is missing or `bd --version` fails, you get an error window that says why.
- **It uses your shell's `PATH`.** bd and your hook scripts see the same environment as in a terminal.
- **Closing the window hides it.** Click the Dock icon to bring it back; Cmd+Q quits.

The app is ad-hoc signed and built on your own machine, so macOS opens it without a notarization prompt. If the Dock keeps showing an old icon after reinstalling, run `killall Dock`. How it works is in [Architecture](architecture.md#desktop-shell).

## Troubleshooting

| What you see                                                    | Likely cause and fix                                                                                                                                                                                                                                |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An empty board and a **Not syncing** pill in the top bar        | abacus can't load beads. Hover the pill for bd's error. Usually `beadsDir` doesn't contain `.beads`, or bd isn't on `PATH` (`cannot run bd`). abacus keeps retrying, so fix it and wait.                                                            |
| `abacus: invalid configuration`, then exit                      | `config.json` doesn't parse or a key is wrong. The message names the key. Add `"$schema"` pointing at `schemas/config.schema.json` for editor validation.                                                                                           |
| `port 4747 is already in use`                                   | Another abacus (or something else) has the port. Set `port` in `config.json` or `ABACUS_PORT=4800`.                                                                                                                                                 |
| `unknown status "…"` when moving a card                         | That lane's `write` status isn't one bd knows. Add it with `bd config set status.custom …`, or change the lane. See [Lanes and bd statuses](#4-lanes-and-bd-statuses).                                                                              |
| A move to In Progress or Done is refused (`claimed`, `blocked`) | bd won't claim a bead assigned to someone else, or close one with open blockers or children. The message offers **Take over** or **Close anyway**. To allow these moves for others' beads, see [`allowOthersBeadStatusChanges`](config.md#general). |
| The desktop app shows an error window on launch                 | The window shows the server's output. Usually `beadsDir` is missing or relative, or bd isn't found.                                                                                                                                                 |
| A theme or font warning at startup                              | A file in `~/.config/abacus/themes/` is invalid; it's skipped. See [Themes](theme.md).                                                                                                                                                              |
