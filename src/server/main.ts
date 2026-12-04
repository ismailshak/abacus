/**
 * The ONLY server file allowed to touch Bun or node:* APIs. It implements
 * Runtime and injects it into createApp. Everything else stays web-standard.
 */
import { watch as fsWatch } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { upgradeWebSocket, websocket } from "hono/bun";
import { createApp } from "./app.ts";
import { BdCliBackend } from "./beads/bd-cli.ts";
import { BeadStore } from "./beads/store.ts";
import { HookRunner } from "./hooks.ts";
import { ConfigError, configFileFor, loadConfig, tildify } from "./config.ts";
import {
  DigestScheduler,
  digestSettings,
  digestStatePath,
  fileDigestState,
  type DigestMessage,
  type DigestState,
} from "./digest.ts";
import type { Config } from "../shared/types.ts";
import type { Runtime } from "./runtime.ts";
import { createShutdown } from "./shutdown.ts";

/** Open config.json with the system's opener: `open` on macOS, `xdg-open` elsewhere. Resolves to a problem, or null. */
async function openConfigFile(runtime: Runtime, file: string): Promise<string | null> {
  const shown = tildify(file, runtime.homeDir());
  if ((await runtime.readTextFile(file)) === null) return `${shown} doesn't exist yet; saving settings creates it`;
  const opener = process.platform === "darwin" ? "open" : "xdg-open";
  try {
    const r = await runtime.spawn([opener, file], { cwd: runtime.homeDir(), timeoutMs: 10_000 });
    return r.code === 0 ? null : `could not open ${shown}: ${r.stderr.trim() || `${opener} exited ${r.code}`}`;
  } catch {
    return `could not open ${shown}: ${opener} isn't available`;
  }
}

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
    async writeTextFile(path, text) {
      const dir = path.slice(0, path.lastIndexOf("/"));
      if (dir) await mkdir(dir, { recursive: true });
      await Bun.write(path, text);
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
  const sidecar = runtime.env("ABACUS_SIDECAR") === "1";
  const backend = new BdCliBackend({
    runtime,
    beadsDir: config.beadsDir,
    buckets: config.buckets,
    claims: { me: config.me, allowOthersBeadStatusChanges: config.allowOthersBeadStatusChanges },
  });
  // The desktop app shows a server that exits before its ready line as an error window with this output, which
  // reads better than a board stuck on a sync error. The browser build keeps retrying instead.
  if (sidecar) {
    const problems = await backend.check();
    if (problems.length > 0) {
      const configFile = tildify(`${loaded.configDir}/config.json`, runtime.homeDir());
      console.error(`abacus: cannot read beads\n${problems.join("\n")}\n(config: ${configFile})`);
      process.exit(1);
    }
  }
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
    buckets: config.buckets,
    waitingPrefix: config.attention.waitingPrefix,
    me: config.me,
    log: console.error,
    onConfirmed: (m, before, after) => hooks.onConfirmed(m, before, after),
  });
  // The digest's last fired day. Outlives a scheduler restarted by a settings save, so a digest that already fired
  // today doesn't fire again. As the app it is a state file; in the browser build only memory (see startDigest).
  let lastFired: string | null = null;
  const digestState: DigestState = sidecar
    ? fileDigestState(digestStatePath(runtime.env, runtime.homeDir()), {
        read: (path) => runtime.readTextFile(path),
        write: (path, text) => runtime.writeTextFile(path, text),
      })
    : { read: async () => lastFired, write: async (day) => void (lastFired = day) };
  // As the desktop app's sidecar, `abacus notify <json>` on stdout is shown as a notification.
  const notify = sidecar
    ? (message: DigestMessage) => console.log(`abacus notify ${JSON.stringify(message)}`)
    : undefined;
  let stopDigest = (): void => undefined;
  const app = createApp({
    runtime,
    loaded,
    store,
    hooks,
    notify,
    onSettingsSaved: (before, after) => {
      if (after.me !== before.me || after.allowOthersBeadStatusChanges !== before.allowOthersBeadStatusChanges) {
        backend.setClaims({ me: after.me, allowOthersBeadStatusChanges: after.allowOthersBeadStatusChanges });
        store.setMe(after.me);
      }
      if (JSON.stringify(after.digest) !== JSON.stringify(before.digest)) {
        stopDigest();
        stopDigest = startDigest(after, store, digestState, notify);
      }
      return [];
    },
    openConfig: () => openConfigFile(runtime, configFileFor(runtime)),
  });
  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch, websocket, idleTimeout: 60 });
  } catch (e) {
    if ((e as { code?: string }).code === "EADDRINUSE") {
      console.error(`port ${port} is already in use`);
      process.exit(1);
    }
    throw e;
  }
  void store.start();
  for (const warning of [...loaded.themes.warnings, ...loaded.themeBundle.warnings]) console.warn(`abacus: ${warning}`);
  console.log(`abacus listening on http://${server.hostname}:${server.port} (config: ${loaded.configDir})`);
  // Machine-readable, for a parent process (the desktop app) to wait on.
  console.log(`abacus ready http://${server.hostname}:${server.port}`);

  stopDigest = startDigest(config, store, digestState, notify);

  const shutdown = createShutdown({
    stop: () => {
      stopDigest();
      store.stop();
    },
    idle: () => store.idle(),
    exit: (code) => process.exit(code),
  });
  process.on("SIGTERM", () => shutdown.signal());
  process.on("SIGINT", () => shutdown.signal());
  // Launched as a sidecar: the parent holds our stdin, so its death (even by SIGKILL) closes it and we follow.
  if (sidecar) {
    process.stdin.on("end", () => void shutdown.graceful());
    process.stdin.on("close", () => void shutdown.graceful());
    process.stdin.resume();
  }
}

/**
 * The daily digest (digest.ts), when config has a `digest` key. As the desktop app's sidecar it notifies through
 * `notify` and keeps the last fired day in a state file. In the browser build nothing can show it (no `notify`), so
 * it logs a line instead and keeps the day in memory only, leaving the state file to the app. Starts once bd's first
 * load has finished. Returns a function that stops it.
 */
function startDigest(
  config: Config,
  store: BeadStore,
  state: DigestState,
  notify: ((message: DigestMessage) => void) | undefined,
): () => void {
  const settings = digestSettings(config.digest);
  if (settings === null) return () => undefined;
  const scheduler = new DigestScheduler({
    settings,
    beads: () => (store.isLoaded ? store.beads().beads : null),
    state,
    deliver:
      notify ??
      ((message) =>
        console.log(
          `abacus: digest (shown only in the desktop app): ${message.title} | ${message.body.replace(/\n/g, " | ")}`,
        )),
    log: console.error,
  });
  let stop: (() => void) | undefined;
  let stopped = false;
  void store.ready().then(() => {
    if (!stopped) stop = scheduler.start();
  });
  return () => {
    stopped = true;
    stop?.();
  };
}

if (import.meta.main) await main();
