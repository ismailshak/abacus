import { Hono } from "hono";
import pkg from "../../package.json";
import { parseMutation } from "../shared/mutations.ts";
import type {
  ApiError,
  ApiErrorCode,
  BeadsResponse,
  ConfigResponse,
  HealthResponse,
  HookRetryResponse,
  StatusesResponse,
} from "../shared/types.ts";
import type { BeadStore } from "./beads/store.ts";
import type { Loaded } from "./config.ts";
import type { HookRunner } from "./hooks.ts";
import type { Runtime } from "./runtime.ts";
import { FONT_PREFIX } from "./theme.ts";

export interface AppDeps {
  runtime: Runtime;
  loaded: Pick<Loaded, "config" | "themeBundle">;
  store: BeadStore;
  /** Absent: no hooks are configured to retry. */
  hooks?: HookRunner;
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

export function createApp({ runtime, loaded, store, hooks }: AppDeps): Hono {
  const app = new Hono();
  const unavailable = (): { error: ApiError } => ({
    error: { code: "unavailable", message: store.error ?? "beads are loading" },
  });

  app.get("/api/health", (c) => c.json({ ok: true, version: pkg.version } satisfies HealthResponse));

  app.get("/api/config", (c) => c.json({ config: loaded.config } satisfies ConfigResponse));

  // The selected theme as CSS custom properties. Chosen at startup, so a theme change needs a restart.
  app.get("/theme.css", (c) =>
    c.body(loaded.themeBundle.css, 200, { "content-type": "text/css; charset=utf-8", "cache-control": "no-cache" }),
  );

  // Only the font files the theme itself declared (looked up by exact name; nothing is read from disk here).
  app.get(`${FONT_PREFIX}:file`, (c) => {
    const font = loaded.themeBundle.fonts.get(c.req.param("file"));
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
