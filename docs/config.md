# Configuration

Local config lives outside the repo, in `~/.config/abacus/` (override the directory with the `ABACUS_CONFIG` env var):

- `config.json`: merged over the built-in defaults. Objects merge; arrays and `buckets.names` replace them. A missing file is fine, an invalid one is a startup error.
- `themes/<name>.json`: your own themes and your overrides of the built-in ones. See [Themes](theme.md).

`config.example.json` has an example of the file. `schemas/config.schema.json` lists every key (reference it via `$schema` for editor validation).

## General

`ABACUS_PORT` overrides the `port` setting.

`beadsDir` is the directory holding the `.beads` database; a leading `~` is expanded.

`allowOthersBeadStatusChanges` (default `false`) lets you move a bead assigned to someone else into any lane, In Progress and Done included, and it stays assigned to them; off, bd refuses those two moves until you take the bead over or close it anyway (see Status moves under [Data layer API](../README.md#data-layer-api)).

`theme` and `colorScheme` set the default theme and colour scheme. See [Themes](theme.md#choosing-a-theme).

## Attention

`attention` sets the needs-attention drawer: `dueSoonDays` (7), `staleActiveDays` (7, for in_progress and review) and `staleOpenDays` (30, for other open beads), in calendar days, plus `dockBadge` (`true`), which shows the overdue count on the desktop app's Dock icon.

## Digest

`digest` turns on a daily notification in the desktop app; without the key there is none. `"digest": { "at": "16:30", "workdaysOnly": true, "overdue": true }` fires at 16:30 local time with the not-closed beads due after today up to tomorrow, then the overdue ones on a second line. `workdaysOnly` (default `true`) covers the next workday instead of tomorrow, so Friday's lists Saturday through Monday, and sends nothing on weekends; `false` covers tomorrow every day. `"overdue": false` (default `true`) leaves the overdue line out. A day with nothing to list sends nothing.

The server checks the clock about once a minute while the app runs (closing the window only hides it), so if the app wasn't running or the laptop was asleep at `at`, the digest fires on the next launch or wake that day; a missed earlier day is skipped. The last day it fired is kept in `$XDG_STATE_HOME/abacus/digest.json` (default `~/.local/state/abacus/digest.json`), so a relaunch doesn't send it twice.

Clicking the notification opens the window on the Big Picture with the needs-attention drawer open. The server sends it by printing `abacus notify {"title":…,"body":…}` on stdout, which the app shows; the browser build has no way to show it and logs the digest instead.

## Buckets

`buckets` groups beads. With `"from": "label"` (the default) a bucket is a label starting with `buckets.prefix` (default `b-`); a `prefix` of `""` means no bucket labels. With `"from": "id"` the bucket is capture group 1 of `buckets.match` tested against the bead id; the default `^(.+)-[^-]+$` takes everything before the last hyphen, as bd does (`home-lab-1` is `home-lab`, `transit-P4_1.2` is `transit`), and an id that doesn't match has no bucket. `buckets.names` maps the bucket key (the label, or the id group) to a display name.

Buckets from the id, or with an empty prefix, are read-only in abacus: the modal shows the bucket as text, and every label counts as an ordinary label. A `match` that doesn't compile or has no capture group is a startup error.

## Epic colours

Each epic's tag gets a colour hashed from `epics.colorFrom`: `"title"` (the default) uses its title without a leading tracker key such as `[SRENG-123] `, so renaming the key keeps the colour; `"id"` uses its bead id, so retitling the epic keeps the colour. The theme sets the saturation and lightness (see [theme.md](theme.md)).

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
