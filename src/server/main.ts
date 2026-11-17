/**
 * The ONLY server file allowed to touch Bun or node:* APIs. It implements
 * Runtime and injects it into createApp. Everything else stays web-standard.
 */
import { watch as fsWatch } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { upgradeWebSocket, websocket } from "hono/bun";
import { createApp } from "./app.ts";
import { BdCliBackend } from "./beads/bd-cli.ts";
import { BeadStore } from "./beads/store.ts";
import { HookRunner } from "./hooks.ts";
import { ConfigError, loadConfig } from "./config.ts";
import type { Runtime } from "./runtime.ts";

/** Map of URL pathname -> file path of an embedded asset (supplied by the generated compile entry). */
export type EmbeddedAssets = Record<string, string>;

export function bunRuntime(assets: EmbeddedAssets = {}): Runtime {
  return {
    env: (name) => Bun.env[name],
    homeDir: () => homedir(),
    async readTextFile(path) {
      const file = Bun.file(path);
      return (await file.exists()) ? file.text() : null;
    },
    async readFile(path) {
      const file = Bun.file(path);
      return (await file.exists()) ? new Uint8Array(await file.arrayBuffer()) : null;
    },
    async listDir(path) {
      try {
        return await readdir(path);
      } catch (e) {
        if ((e as { code?: string }).code === "ENOENT" || (e as { code?: string }).code === "ENOTDIR") return [];
        throw e;
      }
    },
    async staticAsset(pathname) {
      const path = assets[pathname];
      if (!path) return null;
      const headers: Record<string, string> = {};
      if (pathname.startsWith("/assets/")) headers["cache-control"] = "public, max-age=31536000, immutable";
      return new Response(Bun.file(path), { headers });
    },
    async spawn(cmd, { cwd, env, timeoutMs, stdin }) {
      const proc = Bun.spawn(cmd, {
        cwd,
        env: { ...Bun.env, ...env },
        stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
        stdout: "pipe",
        stderr: "pipe",
        timeout: timeoutMs,
        killSignal: "SIGKILL",
      });
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      // Bun's own timeout is the only thing that kills the process, so a signal with a timeout set means it ran out.
      return {
        code: proc.signalCode ? -1 : code,
        stdout,
        stderr,
        timedOut: proc.signalCode !== null && timeoutMs !== undefined,
      };
    },
    watch(dir, onEvent) {
      const watcher = fsWatch(dir, { recursive: true }, (_event, filename) =>
        onEvent(filename ? String(filename) : null),
      );
      watcher.on("error", () => onEvent(null));
      return () => watcher.close();
    },
    upgradeWebSocket,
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
  const { config } = loaded;
  const backend = new BdCliBackend({ runtime, beadsDir: config.beadsDir, bucketPrefix: config.buckets.prefix });
  // Hooks run off the bd queue: the store only tells the runner what bd confirmed, and the runner reports through the store's events.
  const hooks = new HookRunner({
    runtime,
    hooks: config.hooks,
    lanes: config.board.lanes,
    cwd: loaded.configDir,
    emit: (event) => store.broadcast(event),
    log: console.error,
  });
  const store: BeadStore = new BeadStore({
    backend,
    bucketPrefix: config.buckets.prefix,
    me: config.me,
    log: console.error,
    onConfirmed: (m, before, after) => hooks.onConfirmed(m, before, after),
  });
  void store.start();
  for (const warning of [...loaded.themes.warnings, ...loaded.themeBundle.warnings]) console.warn(`abacus: ${warning}`);
  const app = createApp({ runtime, loaded, store, hooks });
  const server = Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch, websocket, idleTimeout: 60 });
  console.log(`abacus listening on http://${server.hostname}:${server.port} (config: ${loaded.configDir})`);
}

if (import.meta.main) await main();
