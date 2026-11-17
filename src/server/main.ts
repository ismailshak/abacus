/**
 * The ONLY server file allowed to touch Bun or node:* APIs. It implements
 * Runtime and injects it into createApp. Everything else stays web-standard.
 */
import { homedir } from "node:os";
import { createApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import type { Runtime } from "./runtime.ts";

/** Map of URL pathname -> file path of an embedded asset (supplied by the generated compile entry). */
export type EmbeddedAssets = Record<string, string>;

function bunRuntime(assets: EmbeddedAssets): Runtime {
  return {
    env: (name) => Bun.env[name],
    homeDir: () => homedir(),
    async readTextFile(path) {
      const file = Bun.file(path);
      return (await file.exists()) ? file.text() : null;
    },
    async staticAsset(pathname) {
      const path = assets[pathname];
      if (!path) return null;
      const headers: Record<string, string> = {};
      if (pathname.startsWith("/assets/")) headers["cache-control"] = "public, max-age=31536000, immutable";
      return new Response(Bun.file(path), { headers });
    },
  };
}

export async function main(assets: EmbeddedAssets = {}): Promise<void> {
  const runtime = bunRuntime(assets);
  let loaded: Awaited<ReturnType<typeof loadConfig>>;
  try {
    loaded = await loadConfig(runtime);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(`abacus: invalid configuration\n${e.message}`);
      process.exit(1);
    }
    throw e;
  }
  const envPort = Number(runtime.env("ABACUS_PORT"));
  const port = Number.isInteger(envPort) && envPort > 0 ? envPort : loaded.config.port;
  const app = createApp({ runtime, loaded });
  const server = Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch });
  console.log(`abacus listening on http://${server.hostname}:${server.port} (config: ${loaded.configDir})`);
}

if (import.meta.main) await main();
