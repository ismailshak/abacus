# Using abacus

```
┌ Top bar: Board | Big Picture · search · filters · sync pill · theme · settings ┐
│                                                                                 │
│  Board (g b)                         Big Picture (g p)                          │
│  ┌─────────┬────────────┬──────┐     ┌──────────────────────────────────────┐   │
│  │ Backlog │ In Progress│ Done │     │ Epic tree: buckets › epics › beads   │   │
│  │  card   │   card     │ card │     ├──────────────────────────────────────┤   │
│  │  card   │            │      │     │ Needs attention (a):                 │   │
│  └─────────┴────────────┴──────┘     │ Overdue · Due soon · Waiting · Stale │   │
│                                      └──────────────────────────────────────┘   │
│  On any bead:  Enter → bead modal     r → dependency graph     Cmd+P → go to  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

Everything works from the keyboard. Press `?` anywhere for the shortcuts that apply where you are.

## Board

Lanes come from `board.lanes` (see [Lanes](config.md#lanes)). A card shows its title, priority, a blocked marker, bucket, parent epic, who it's waiting on, due date, and the assignee when it isn't you. A marker beside the title means the bead has an `external_ref`. Subtasks are grouped under their parent, and the groups fold.

- **Move a card** by dragging it, `H`/`L` for the next lane over, or `m 1`…`m 9` for lane N. The card moves at once and snaps back if bd refuses.
- **Priority:** `0`–`4` sets P0–P4. The names come from `priorities`.
- **Search and filter:** `/` searches. `f` then a letter filters by epic, bucket, type, label, priority or assignee; the capital letters (`f E`, `f B`, `f T`, `f P`, `f A`) filter to the focused card's value. `f x` shows only beads with links, `f c` clears everything. Filters live in the URL, so a filtered board can be bookmarked.
- **Done** shows beads closed within [`board.doneWindowDays`](config.md#board). A search covers all of them.
- **Deferred** beads (status `deferred`, or a future defer date) are hidden unless `board.showDeferred` is on or you toggle them in the Backlog lane.

## Bead modal

Enter or Space opens a bead: title, description, design, acceptance criteria, notes, comments, and its metadata panel (status, priority, assignee, due, defer, bucket, labels, dependencies). Click a field or press `e` to edit the description. Shift+Enter or Cmd+Enter saves and Esc cancels.

If someone else changed the same field in bd while you were editing, abacus reports a conflict instead of overwriting their change.

Links to other beads in the text open them in place; Backspace goes back. `g e` opens the bead's epic and `g x` opens its first [link](config.md#link-rules). `y y` copies the ID and `y x` copies a link that opens this bead (`?bead=<id>`).

## Big Picture

`g p` shows every epic as a tree, grouped by bucket, with progress toward each epic's children. Enter opens an epic, and `n` opens the row's next ready bead.

### Needs attention

The drawer under the tree (`a` toggles it, `w` moves focus between tree and drawer) has four columns, or three with Waiting on switched off:

| Column     | Lists                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------ |
| Overdue    | Open beads whose due date has passed                                                                         |
| Due soon   | Open beads due within `attention.dueSoonDays`                                                                |
| Waiting on | Beads with a `<waitingPrefix><name>` label (`waiting:sam`), one row per person, with how long they've waited |
| Stale      | Beads in `activeStatuses` untouched for `staleActiveDays`, other open beads for `staleOpenDays`              |

The Waiting on switch at the right of the bar turns that column and the waiting chips on and off; it saves to config.json (`attention.showWaiting`). The defaults are in [Attention](config.md#attention). The drawer opens by itself when you enter the Big Picture and something is overdue or due soon.

## Dependency graph

`r` shows a bead's blockers, dependents and related beads, as a graph around it. On a tree row it shows the whole epic's graph. Press `?` in the graph for its keys.

## Conventions abacus reads from bd

abacus adds no fields of its own to bd. It reads plain bd data in a few particular ways:

| bd data                         | What abacus does with it                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue type `epic`, and `parent` | Epics are the roots of the Big Picture tree and the coloured tag on their children's cards. They aren't cards unless `board.showEpicCards` is on. |
| `b-` labels                     | The bead's bucket. See [Buckets](config.md#buckets).                                                                                              |
| `waiting:<name>` labels         | "Waiting on Name" on the card and in the attention drawer. The prefix is `attention.waitingPrefix`, see [Attention](config.md#attention).         |
| `blocks` dependencies           | A bead with an open blocker shows as blocked.                                                                                                     |

## Keyboard shortcuts

Press `?` for the full list. The ones you'll use most:

| Key                              | Does                                   |
| -------------------------------- | -------------------------------------- |
| `j` `k` `h` `l` / arrows         | Move focus                             |
| Enter / Space                    | Open the focused bead                  |
| Cmd+P (Ctrl+P)                   | Go to a bead by ID or title            |
| `g b` / `g p`                    | Board / Big Picture                    |
| `H` `L`, `m 1`…`m 9`             | Move the card a lane over / to lane N  |
| `0`–`4`                          | Set priority                           |
| `/`, `f …`, `f c`                | Search, filter, clear                  |
| `r`                              | Dependency graph                       |
| `e`                              | Edit the description                   |
| `d d`, then `u` (Cmd+Z on macOS) | Delete (asks first), undo              |
| `y y` / `y x`                    | Copy ID / link                         |
| `K`                              | Show the focused item's tooltip        |
| `t` / `T`                        | Theme menu / cycle light, dark, system |
| `,`                              | Settings                               |
| `?`                              | Help                                   |
