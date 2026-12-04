# Configuration

Config lives outside the repo, in `~/.config/abacus/`. The `ABACUS_CONFIG` environment variable sets a different directory.

```
~/.config/abacus/
├── config.json        merged over the built-in defaults
└── themes/<name>.json your own themes and overrides of the built-in ones (see Themes)
```

- **`config.json` is optional.** With no file, the built-in defaults apply. When the file exists, objects in it merge with the defaults key by key, while arrays (and `buckets.names`) replace the default outright. An invalid file stops startup with a message naming the bad key.
- **Settings (`,`) writes to it.** It changes only the keys you touched. A value equal to its default is removed from the file. The rest of the file (other keys, formatting, order) is left alone.
- **Settings changes only some keys:** `theme`, `colorScheme`, `me`, `allowOthersBeadStatusChanges`, `statusNames`, `priorities`, `buckets.names`, the `board` display keys (all but `lanes`), `attention` and `digest`. Everything else is file-only: edit `config.json` and restart.

[`config.example.json`](../config.example.json) is a full example. [`schemas/config.schema.json`](../schemas/config.schema.json) lists every key. Point your file's `$schema` at it to get validation and completion in your editor.

## General

| Key                            | Default                | Meaning                                                                                                                                                                                                                                   |
| ------------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `beadsDir`                     | `"."`                  | The directory that contains `.beads`. `~` is expanded. `.` means the directory abacus was started from. Required in the [desktop app](getting-started.md#desktop-app).                                                                    |
| `port`                         | `4747`                 | The port abacus listens on, on `127.0.0.1` only. The `ABACUS_PORT` environment variable overrides it. Ignored by the [desktop app](getting-started.md#desktop-app).                                                                       |
| `me`                           | `""`                   | Your bd assignee name. Used for the "Me" filter, and to tell your beads from other people's. See [Getting started](getting-started.md#3-tell-abacus-who-you-are).                                                                         |
| `allowOthersBeadStatusChanges` | `false`                | Lets you move a bead assigned to someone else into In Progress or Done, and it stays assigned to them. Off, bd refuses those two moves until you take the bead over or close it anyway. See [Status moves](architecture.md#status-moves). |
| `theme`, `colorScheme`         | `"abacus"`, `"system"` | The default theme and colour scheme. See [Themes](theme.md#choosing-a-theme).                                                                                                                                                             |

Other environment variables: `ABACUS_BD` runs a different `bd` binary (default: `bd` on `PATH`).

## Board

| Key                      | Default         | Meaning                                                                               |
| ------------------------ | --------------- | ------------------------------------------------------------------------------------- |
| `board.density`          | `"comfortable"` | `comfortable` or `compact` cards.                                                     |
| `board.doneWindowDays`   | `7`             | The Done lane shows beads closed in the last N days. A search still finds older ones. |
| `board.showEpicCards`    | `false`         | Show epics as cards too, not only as tags on their children.                          |
| `board.showEpicTags`     | `true`          | Show the parent epic's tag on cards.                                                  |
| `board.showBuckets`      | `true`          | Show the bucket tag on cards.                                                         |
| `board.showExternalRefs` | `true`          | Show a marker on cards that have an `external_ref`.                                   |
| `board.showDeferred`     | `false`         | Show deferred beads in the Backlog. The Backlog lane also has its own toggle.         |
| `board.lanes`            | see below       | The lanes, left to right.                                                             |

### Lanes

Each lane in `board.lanes` has:

| Field      | Meaning                                                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`      | A stable ID, used by [hooks](#hooks) (`toLane`) and by the theme's `lane-<key>` colour.                                                                                                                         |
| `name`     | The lane's heading.                                                                                                                                                                                             |
| `statuses` | The bd statuses shown in this lane. A status in no lane shows in the first lane.                                                                                                                                |
| `write`    | The status a card gets when it's dropped here. It must be one bd knows. For a custom status, see [Lanes and bd statuses](getting-started.md#4-lanes-and-bd-statuses).                                           |
| `sort`     | `priority`: by priority, then due date, then oldest first. `started`: the same, but oldest by when work started. Both put deferred beads first, soonest defer date first. `recent`: most recently closed first. |

The lane that writes `closed` is the Done lane, and it gets `doneWindowDays`. The defaults:

| Lane        | Shows statuses                | A card dropped here becomes |
| ----------- | ----------------------------- | --------------------------- |
| Backlog     | `open`, `deferred`, `blocked` | `open`                      |
| In Progress | `in_progress`                 | `in_progress`               |
| Done        | `closed`                      | `closed`                    |

Your `lanes` array replaces them, so list every lane you want.

## Names

| Key           | Default                                                                                 | Meaning                                                                                               |
| ------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `statusNames` | `open` "Open", `in_progress` "In progress", `review` "In review", …                     | Display names for bd statuses. An unnamed status shows as itself. Settings lists every status bd has. |
| `priorities`  | `["Drop everything", "This week's focus", "Normal backlog", "Nice to have", "Someday"]` | Names for P0 to P4. A missing one shows as `P<n>`.                                                    |

## Attention

`attention` sets the [needs-attention drawer](using.md#needs-attention), in calendar days:

| Key               | Default                     | Meaning                                                                                           |
| ----------------- | --------------------------- | ------------------------------------------------------------------------------------------------- |
| `dueSoonDays`     | `7`                         | "Due soon" covers beads due within this many days.                                                |
| `staleActiveDays` | `7`                         | A bead in one of `activeStatuses` untouched this long is stale.                                   |
| `staleOpenDays`   | `30`                        | Any other open bead untouched this long is stale.                                                 |
| `activeStatuses`  | `["in_progress", "review"]` | bd statuses that count as moving. A list here replaces the default. Not in Settings.              |
| `waitingPrefix`   | `"waiting:"`                | Label prefix that marks who a bead waits on (`waiting:sam`). `""` turns it off. Not in Settings.  |
| `showWaiting`     | `true`                      | Show the Waiting on column and the waiting chips. The needs-attention drawer has a switch for it. |
| `dockBadge`       | `true`                      | Desktop app: show the overdue count on the Dock icon.                                             |

`activeStatuses` and `waitingPrefix` are file-only, and `waitingPrefix` needs a restart. `showWaiting` is also in Settings, and the drawer's Waiting on switch writes it. With `"showWaiting": false`, or `"waitingPrefix": ""`, the drawer drops its Waiting on column and cards and bead panels stop showing waiting chips.

The progress bar on epic rows follows the board: one segment per lane, worded by the display name of the status the lane writes (`statusNames`), plus fixed segments for done and deferred. A config with no `review` lane counts review beads with the first lane.

## Digest

`digest` turns on a daily notification in the desktop app. Without the key there is none.

```json
"digest": { "at": "16:30", "workdaysOnly": true, "overdue": true }
```

At 16:30 local time this lists the beads that aren't closed and are due tomorrow. A second line lists the overdue ones.

- `workdaysOnly` (default `true`) covers the next workday instead of tomorrow, so Friday's digest lists Saturday through Monday. It sends nothing on weekends. Set it to `false` to cover tomorrow, every day.
- `"overdue": false` (default `true`) leaves out the overdue line.
- A day with nothing to list sends nothing.

If the app wasn't running or was asleep at `at`, the digest goes out when it next starts or wakes that day; a missed earlier day is skipped. Clicking the notification opens the Big Picture with the drawer open. The browser build can't show notifications, so it logs the digest instead.

## Buckets

Buckets group beads above epics, for example work and home. There are two ways to set them up:

- **From labels** (`"from": "label"`, the default). A bucket is a label starting with `buckets.prefix` (default `b-`), so a bead labelled `b-work` is in the `b-work` bucket. A `prefix` of `""` turns label buckets off.
- **From bead IDs** (`"from": "id"`). The bucket is capture group 1 of `buckets.match` tested against the bead ID. The default `^(.+)-[^-]+$` takes everything before the last hyphen, as bd does: `home-lab-1` is in `home-lab`, and `transit-P4_1.2` is in `transit`. An ID that doesn't match has no bucket.

`buckets.names` maps a bucket key (the label, or the ID group) to a display name, e.g. `{ "b-work": "Work" }`. You can edit these names in Settings.

Buckets from IDs, or with an empty prefix, are read-only in abacus: the bead modal shows the bucket as text, and every label counts as an ordinary label. A `match` that doesn't compile or has no capture group stops startup.

## Epic colours

Each epic's tag gets a colour from a hash of `epics.colorFrom`:

- `"title"` (the default) hashes the title without a leading tracker key such as `[PROJ-123] `, so changing the key keeps the colour.
- `"id"` hashes the bead ID, so retitling the epic keeps the colour.

The theme sets the saturation and lightness (see [Themes](theme.md)).

## Link rules

`links` turns a bead's ID, `external_ref` or bd metadata into links to items elsewhere, such as a tracker ticket or a pull request. The links are listed in the bead modal, and `g x` or `o` opens the first one.

Each rule has:

- `from`: `id`, `external_ref` or `metadata.<key>`.
- `match`: a regex.
- `url`, and an optional `label`. Both are templates: `{0}` is the whole match, `{1}`…`{9}` are the capture groups, and `{1:upper}` and `{1:lower}` change case.

The defaults are an example `id` rule for `tracker-…` IDs, and an `external_ref` rule that links any URL. Setting `links` replaces both.

```json
{
  "from": "id",
  "match": "^trk-([a-z]+)(\\d+)$",
  "url": "https://tracker.example.com/browse/{1:upper}-{2}",
  "label": "{1:upper}-{2}"
}
```

### Metadata rules

A `metadata.<key>` rule reads that key of the bead's bd metadata (`bd update <id> --metadata '{"<key>": …}'`). A string value is tested once. An array is tested element by element, so one rule can give several links.

Add `card` to such a rule to put a marker on the cards that have its links: an icon at the end of the title, with a count when there are several. Clicking it opens the link, or a list of them.

- `card.icon` is `link` (the default) or `pull-request`.
- `card.name` names the links in the tooltip: `"PR"` gives "2 PRs".
- Rules with the same `from` share one marker.

```json
{
  "from": "metadata.links",
  "match": "^https://code\\.example\\.com/([^/]+)/pull/(\\d+)$",
  "url": "{0}",
  "label": "{1}#{2}",
  "card": { "icon": "pull-request", "name": "PR" }
}
```

## Hooks

`hooks` (default `[]`) run a command on your machine when a bead's status changes. Use them to keep another tracker in step. abacus knows nothing about any tracker: the command is yours (a script or a CLI).

```json
{
  "hooks": [
    {
      "name": "Sync tracker",
      "event": "status-change",
      "match": "^trk-([a-z]+)(\\d+)$",
      "toLane": ["progress", "done"],
      "command": ["~/bin/sync-tracker", "{1:upper}-{2}", "{laneName}"],
      "timeoutMs": 30000
    }
  ]
}
```

| Key          | Meaning                                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`       | Optional. Shown in toasts. Default `hooks[<index>]`.                                                                                                                 |
| `event`      | Required. `status-change` (the only event so far).                                                                                                                   |
| `from`       | Optional. `id` (default) or `external_ref`: the field `match` tests. `metadata.<key>` isn't accepted (startup rejects it): one hook runs one command from one match. |
| `match`      | Optional. A regex on that field. A bead that doesn't match skips the hook. Without it, every bead matches.                                                           |
| `fromLane`   | Optional. Lane keys (`board.lanes[].key`); the old lane must be one of them.                                                                                         |
| `toLane`     | Optional. Lane keys; the new lane must be one of them.                                                                                                               |
| `fromStatus` | Optional. bd statuses; the old status must be one of them.                                                                                                           |
| `toStatus`   | Optional. bd statuses; the new status must be one of them.                                                                                                           |
| `command`    | Required. An argv array of at least one element. A leading `~` in the first element is expanded.                                                                     |
| `timeoutMs`  | Optional. An integer of at least 1, default 30000. The command is killed after this long.                                                                            |

Every filter you give must match. A bead's lane is the first lane whose `statuses` contains its status. A status in no lane has no lane: `lane` is empty, and lane filters don't match it.

### When hooks run

Hooks run only for status changes made in abacus (dragging a card, a keyboard move, the status select, claim, close, reopen). They run only after bd has confirmed the write and the status has really changed, so a refused or rolled-back change runs nothing. Changes made outside abacus, such as `bd update` on the command line, don't run hooks, even though the board shows them.

### Placeholders

These work in each `command` element:

| Placeholder                    | Value                                                  |
| ------------------------------ | ------------------------------------------------------ |
| `{id}`, `{title}`              | The bead's ID and title                                |
| `{status}`, `{fromStatus}`     | The new and old status                                 |
| `{lane}`, `{fromLane}`         | The new and old lane keys                              |
| `{laneName}`, `{fromLaneName}` | The new and old lane names                             |
| `{0}`…`{9}`                    | The regex groups of `match`, with `:upper` or `:lower` |

The command is never passed through a shell, so a title such as `$(rm -rf ~)` arrives as plain text.

Startup fails, with a message naming the key, if `match` is not a valid regex, a lane key doesn't exist, a placeholder is unknown, or `{0}`…`{9}` is used without a `match`. For example:

```
hooks[0].toLane[1] "don" is not a lane key (lanes: backlog, progress, done)
```

### What the command gets

- **Working directory:** the config directory.
- **Environment:** abacus's own, plus `ABACUS_EVENT`, `ABACUS_BEAD_ID`, `ABACUS_STATUS`, `ABACUS_FROM_STATUS`, `ABACUS_LANE` and `ABACUS_FROM_LANE`. The lane variables hold lane keys, and are empty when there is no lane.
- **Stdin:** the event as JSON.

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

### Order

Hooks never hold up the board, however slow they are. They run one at a time, in their own queue: all matching hooks for one change run in config order. Two quick moves of the same bead reach your tracker in the order you made them.

### Failures

A non-zero exit, a timeout or a command that can't be started counts as a failure. A failure never undoes or changes the bead.

The app shows a toast that stays until you dismiss it. It gives:

- the hook's name and the bead's ID;
- the exit code, or "timed out";
- the end of stderr (about 2 KB);
- **Retry** and **Dismiss** buttons.

The server log has the failure too. Retry runs the same command again, with the same environment and stdin.

A success shows a short toast that clears itself. If the command printed anything, the toast includes its last non-empty line of output (up to 200 characters), so a hook can say what it did, for example `PROJ-12: To Do -> In Progress`.
