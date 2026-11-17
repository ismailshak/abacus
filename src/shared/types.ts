export interface Lane {
  key: string;
  name: string;
  statuses: string[];
  write: string;
  sort: "priority" | "started" | "recent";
}

export interface LinkRule {
  from: "id" | "external_ref";
  match: string;
  url: string;
  label?: string;
}

export interface Config {
  $schema?: string;
  theme: string;
  colorScheme: "system" | "light" | "dark";
  me: string;
  beadsDir: string;
  port: number;
  board: {
    density: "comfortable" | "compact";
    doneWindowDays: number;
    showEpics: boolean;
    showBuckets: boolean;
    showDeferred: boolean;
    lanes: Lane[];
  };
  statusNames: Record<string, string>;
  priorities: string[];
  epics: { colorFrom: string };
  buckets: { prefix: string; names: Record<string, string> };
  links: LinkRule[];
}

export interface Theme {
  $schema?: string;
  name: string;
  fonts: (string | Record<string, unknown>)[];
  palette: Record<string, string>;
  tokens: Record<string, string>;
  dark?: Record<string, string>;
}

/** Payload of GET /api/config. */
export interface ConfigResponse {
  config: Config;
  theme: Theme;
}

/** Payload of GET /api/health. */
export interface HealthResponse {
  ok: true;
  version: string;
}
