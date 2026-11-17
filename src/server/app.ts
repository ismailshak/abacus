import { Hono } from "hono";
import pkg from "../../package.json";
import type { ConfigResponse, HealthResponse } from "../shared/types.ts";
import type { Loaded } from "./config.ts";
import type { Runtime } from "./runtime.ts";

export interface AppDeps {
  runtime: Runtime;
  loaded: Pick<Loaded, "config" | "theme">;
}

export function createApp({ runtime, loaded }: AppDeps): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => c.json({ ok: true, version: pkg.version } satisfies HealthResponse));

  app.get("/api/config", (c) => c.json({ config: loaded.config, theme: loaded.theme } satisfies ConfigResponse));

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
