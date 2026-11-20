import { Hono } from "hono";
import { canonicalTheme, isScheme, parseCookies, SCHEME_COOKIE, THEME_COOKIE } from "../shared/theme-choice.ts";
import { parseMutation } from "../shared/mutations.ts";
import type {
  ApiError,
  ApiErrorCode,
  BeadsResponse,
  CommentsResponse,
  ConfigResponse,
  HealthResponse,
  DigestTestResponse,
  HookRetryResponse,
  SettingsResponse,
  StatusesResponse,
  ThemesResponse,
  Config,
} from "../shared/types.ts";
import { BUILD } from "./build-info.ts";
import { BackendError } from "./beads/backend.ts";
import type { BeadStore } from "./beads/store.ts";
import { ConfigError, type Loaded } from "./config.ts";
import { collectDigest, digestSettings, testDigestMessage, type DigestMessage } from "./digest.ts";
import { parseSettingsUpdate, saveSettings } from "./settings.ts";
import type { HookRunner } from "./hooks.ts";
import type { Runtime } from "./runtime.ts";
import { FONT_PREFIX } from "./theme.ts";

export interface AppDeps {
  runtime: Runtime;
  loaded: Pick<Loaded, "config" | "themeBundle" | "themes">;
  store: BeadStore;
  /** Absent: no hooks are configured to retry. */
  hooks?: HookRunner;
  /** Shows a notification, as the digest does (desktop app). Absent: nothing can show one. */
  notify?: (message: DigestMessage) => void;
  /**
   * Settings were saved and `loaded` updated: apply what the server holds elsewhere. Returns the saved settings that
   * need a restart.
   */
  onSettingsSaved?: (before: Config, after: Config) => string[];
  /** Opens config.json in the user's app for it (the server runs on the user's machine). Resolves to a problem, or null. */
  openConfig?: () => Promise<string | null>;
}

export const HTTP_STATUS: Record<ApiErrorCode, 400 | 404 | 409 | 502 | 503> = {
  invalid: 400,
  not_found: 404,
  conflict: 409,
  claimed: 409,
  blocked: 409,
  bd_failed: 502,
  unavailable: 503,
};

export function createApp({ runtime, loaded, store, hooks, notify, onSettingsSaved, openConfig }: AppDeps): Hono {
  const app = new Hono();
  const unavailable = (): { error: ApiError } => ({
    error: { code: "unavailable", message: store.error ?? "beads are loading" },
  });

  app.get("/api/health", (c) => c.json({ ok: true, ...BUILD } satisfies HealthResponse));

  app.get("/api/config", (c) => c.json({ config: loaded.config } satisfies ConfigResponse));

  // Save the settings modal (settings.ts). One save at a time, so each diffs against the config the last one left.
  let saving: Promise<unknown> = Promise.resolve();
  app.put("/api/config", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = undefined;
    }
    const run = saving.then(async (): Promise<SettingsResponse> => {
      const { before, config } = await saveSettings(runtime, loaded, parseSettingsUpdate(body));
      if (config === before) return { config, restart: [] };
      const restart = onSettingsSaved?.(before, config) ?? [];
      store.broadcast({ type: "config", config });
      return { config, restart };
    });
    saving = run.catch(() => undefined);
    try {
      return c.json(await run);
    } catch (e) {
      if (e instanceof ConfigError) return c.json({ error: { code: "invalid", message: e.message } }, 400);
      const message = `could not save config.json: ${e instanceof Error ? e.message : String(e)}`;
      return c.json({ error: { code: "invalid", message } }, 500);
    }
  });

  // The settings modal's Open config.json link.
  app.post("/api/config/open", async (c) => {
    const problem = openConfig ? await openConfig() : "config.json can't be opened from here";
    if (problem === null) return c.json({ ok: true });
    return c.json({ error: { code: "unavailable", message: problem } }, 503);
  });

  // Today's digest, shown now: ignores digest.at and never records the day, so the real one still fires. Works with
  // no digest key (its defaults). Nothing to report: a sample instead.
  app.post("/api/digest/test", async (c) => {
    if (!(await store.ready())) return c.json(unavailable(), 503);
    const settings = digestSettings(loaded.config.digest ?? { at: "00:00" });
    if (settings === null) return c.json(unavailable(), 503);
    const { message, sample } = testDigestMessage(collectDigest(store.beads().beads, Date.now(), settings));
    notify?.(message);
    return c.json({ delivered: notify !== undefined, sample, ...message } satisfies DigestTestResponse);
  });

  app.get("/api/themes", (c) =>
    c.json({
      themes: loaded.themes.list(),
      defaultTheme: loaded.config.theme,
      defaultScheme: loaded.config.colorScheme,
    } satisfies ThemesResponse),
  );

  // A theme as CSS custom properties. Theme and colour scheme are each the first valid of: query (?theme=, ?scheme=),
  // cookie (abacus-theme, abacus-scheme), config default. Bad values fall through to the next source, never an error.
  app.get("/theme.css", async (c) => {
    const cookies = parseCookies(c.req.header("cookie"));
    const theme =
      [c.req.query("theme"), cookies[THEME_COOKIE]]
        .map((n) => (n === undefined ? n : canonicalTheme(n)))
        .find((n) => n !== undefined && loaded.themes.has(n)) ?? loaded.config.theme;
    const scheme = [c.req.query("scheme"), cookies[SCHEME_COOKIE]].find(isScheme) ?? loaded.config.colorScheme;
    let bundle = loaded.themeBundle;
    try {
      bundle = (await loaded.themes.bundle(theme, scheme)) ?? bundle;
    } catch {
      // e.g. a font file became unreadable: serve the configured theme rather than failing the page
    }
    return c.body(bundle.css, 200, {
      "content-type": "text/css; charset=utf-8",
      "cache-control": "no-cache",
      vary: "cookie",
    });
  });

  // Only the font files a theme itself declared (looked up by exact name; nothing is read from disk here).
  app.get(`${FONT_PREFIX}:theme/:file`, async (c) => {
    const bundle = await loaded.themes.bundle(c.req.param("theme"), loaded.config.colorScheme)?.catch(() => null);
    const font = bundle?.fonts.get(c.req.param("file"));
    if (!font) return c.text("not found", 404);
    return c.body(font.bytes, 200, { "content-type": font.type, "cache-control": "public, max-age=3600" });
  });

  app.get("/api/beads", async (c) => {
    if (!(await store.ready())) return c.json(unavailable(), 503);
    return c.json(store.beads() satisfies BeadsResponse);
  });

  app.get("/api/beads/:id", async (c) => {
    if (!(await store.ready())) return c.json(unavailable(), 503);
    const bead = store.bead(c.req.param("id"));
    if (!bead) return c.json({ error: { code: "not_found", message: `no bead ${c.req.param("id")}` } }, 404);
    return c.json(bead);
  });

  app.get("/api/beads/:id/comments", async (c) => {
    if (!(await store.ready())) return c.json(unavailable(), 503);
    const id = c.req.param("id");
    if (!store.bead(id)) return c.json({ error: { code: "not_found", message: `no bead ${id}` } }, 404);
    try {
      return c.json({ comments: await store.comments(id) } satisfies CommentsResponse);
    } catch (e) {
      const error =
        e instanceof BackendError
          ? e.toApiError()
          : { code: "bd_failed", message: e instanceof Error ? e.message : String(e) };
      return c.json({ error }, HTTP_STATUS[error.code as ApiErrorCode]);
    }
  });

  // When each waiting:<name> label was added (bd's audit events), for the Waiting on column's wait times.
  app.get("/api/waiting", async (c) => {
    if (!(await store.ready())) return c.json(unavailable(), 503);
    return c.json(await store.waitingSince());
  });

  app.get("/api/statuses", async (c) => {
    if (!(await store.ready())) return c.json(unavailable(), 503);
    return c.json({ statuses: store.statusList() } satisfies StatusesResponse);
  });

  app.post("/api/mutations", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      body = undefined;
    }
    const parsed = parseMutation(body);
    if ("code" in parsed) {
      const mutationId = (body as { mutationId?: unknown } | undefined)?.mutationId;
      return c.json({ ok: false, mutationId: typeof mutationId === "string" ? mutationId : "", error: parsed }, 400);
    }
    await store.ready();
    const res = await store.mutate(parsed);
    return res.ok ? c.json(res) : c.json(res, HTTP_STATUS[res.error.code]);
  });

  // Re-run a hook run exactly as it ran. Answers at once; the result arrives as a `hook` event with retryOf.
  app.post("/api/hooks/:runId/retry", (c) => {
    const runId = c.req.param("runId");
    const next = hooks?.retry(runId) ?? null;
    if (next === null) return c.json({ error: { code: "not_found", message: `no hook run ${runId}` } }, 404);
    return c.json({ ok: true, runId: next } satisfies HookRetryResponse);
  });

  app.get(
    "/api/events",
    runtime.upgradeWebSocket(() => {
      let unsubscribe: (() => void) | undefined;
      return {
        onOpen(_event, ws) {
          unsubscribe = store.subscribe((event) => ws.send(JSON.stringify(event)));
        },
        onClose() {
          unsubscribe?.();
        },
        onError() {
          unsubscribe?.();
        },
      };
    }),
  );

  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  // Built UI: exact asset first, then SPA fallback to index.html (but a missing file with an extension is a 404).
  app.get("*", async (c) => {
    const { pathname } = new URL(c.req.url);
    const asset = await runtime.staticAsset(pathname);
    if (asset) return asset;
    if (/\.[A-Za-z0-9]+$/.test(pathname)) return c.text("not found", 404);
    const index = await runtime.staticAsset("/index.html");
    return index ?? c.text("UI is not embedded; in development open the Vite dev server instead.", 404);
  });

  return app;
}
