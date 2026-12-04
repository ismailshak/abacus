import type { Config } from "../shared/types.ts";

/** Built-in defaults. Local config is merged over these. Keep generic. */
export const DEFAULT_CONFIG: Config = {
  theme: "abacus",
  colorScheme: "system",
  me: "",
  allowOthersBeadStatusChanges: false,
  beadsDir: ".",
  port: 4747,
  board: {
    density: "comfortable",
    doneWindowDays: 7,
    showEpicCards: false,
    showEpicTags: true,
    showBuckets: true,
    showExternalRefs: true,
    showDeferred: false,
    lanes: [
      { key: "backlog", name: "Backlog", statuses: ["open", "deferred", "blocked"], write: "open", sort: "priority" },
      { key: "progress", name: "In Progress", statuses: ["in_progress"], write: "in_progress", sort: "started" },
      { key: "done", name: "Done", statuses: ["closed"], write: "closed", sort: "recent" },
    ],
  },
  attention: {
    dueSoonDays: 7,
    staleActiveDays: 7,
    staleOpenDays: 30,
    activeStatuses: ["in_progress", "review"],
    waitingPrefix: "waiting:",
    showWaiting: true,
    dockBadge: true,
  },
  statusNames: {
    open: "Open",
    in_progress: "In progress",
    review: "In review",
    closed: "Closed",
    deferred: "Deferred",
    blocked: "Blocked",
  },
  priorities: ["Drop everything", "This week's focus", "Normal backlog", "Nice to have", "Someday"],
  epics: { colorFrom: "title" },
  buckets: {
    from: "label",
    prefix: "b-",
    match: "^(.+)-[^-]+$",
    names: { "b-work": "Work", "b-home": "Home" },
  },
  links: [
    {
      from: "id",
      match: "^tracker-([a-z]+)(\\d+)$",
      url: "https://tracker.example.com/browse/{1:upper}-{2}",
      label: "{1:upper}-{2}",
    },
    { from: "external_ref", match: "^(https?://\\S+)$", url: "{1}", label: "Link" },
  ],
  hooks: [],
};
