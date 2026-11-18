// Process-level: the server run as a child, the way the desktop app runs it.
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAIN = join(import.meta.dir, "../src/server/main.ts");
const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function freePort(): number {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = s.port ?? 0;
  void s.stop(true);
  return port;
}

/**
 * Env that keeps the server off real data: temp config dir and home, a beads dir with an empty .beads, no bd on
 * PATH, and ABACUS_BD set to a stub that answers every command with [] (`bd: false` leaves ABACUS_BD unset).
 */
function isolated(
  port: number,
  extra: Record<string, string> = {},
  opts: { beads?: boolean; bd?: boolean; config?: Record<string, unknown> } = {},
): { env: Record<string, string>; beadsDir: string } {
  const dir = mkdtempSync(join(tmpdir(), "abacus-sidecar-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const beadsDir = join(dir, "beads");
  mkdirSync(beadsDir);
  if (opts.beads !== false) mkdirSync(join(beadsDir, ".beads"));
  const bd = join(dir, "bd-stub");
  writeFileSync(bd, "#!/bin/sh\necho '[]'\n");
  chmodSync(bd, 0o755);
  writeFileSync(join(dir, "config.json"), JSON.stringify(opts.config ?? { beadsDir }));
  const env: Record<string, string> = {
    PATH: "/usr/bin:/bin",
    HOME: dir,
    ABACUS_CONFIG: dir,
    ABACUS_PORT: String(port),
    ...(opts.bd === false ? {} : { ABACUS_BD: bd }),
    ...extra,
  };
  return { env, beadsDir };
}

const isolatedEnv = (...args: Parameters<typeof isolated>): Record<string, string> => isolated(...args).env;

/** Run the server to exit; resolves with its exit code, stdout and stderr. */
async function runToExit(env: Record<string, string>): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, MAIN], { env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  cleanups.push(() => proc.kill("SIGKILL"));
  const [code, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code, stdout, stderr };
}

/** Resolves with the first stdout line that matches. */
async function waitForLine(stream: ReadableStream<Uint8Array>, re: RegExp): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error(`stream ended before ${re}: ${buf}`);
    buf += decoder.decode(value, { stream: true });
    const hit = buf.split("\n").find((l) => re.test(l));
    if (hit) {
      reader.releaseLock();
      return hit;
    }
  }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function until(cond: () => boolean, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(25);
  }
}

describe("sidecar process", () => {
  test("prints the ready line, serves /api/health on 127.0.0.1, and exits on SIGTERM", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, MAIN], {
      env: isolatedEnv(port),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    cleanups.push(() => proc.kill("SIGKILL"));
    expect(await waitForLine(proc.stdout, /^abacus ready /)).toBe(`abacus ready http://127.0.0.1:${port}`);
    expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);
    proc.kill("SIGTERM");
    expect(await proc.exited).toBe(0);
  });

  test("without ABACUS_SIDECAR a closed stdin does not stop the server", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, MAIN], {
      env: isolatedEnv(port),
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    cleanups.push(() => proc.kill("SIGKILL"));
    await waitForLine(proc.stdout, /^abacus ready /);
    void proc.stdin.end();
    await Bun.sleep(400);
    expect(proc.exitCode).toBeNull();
    expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);
  });

  test("with ABACUS_SIDECAR=1 the server exits when stdin closes", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, MAIN], {
      env: isolatedEnv(port, { ABACUS_SIDECAR: "1" }),
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    cleanups.push(() => proc.kill("SIGKILL"));
    await waitForLine(proc.stdout, /^abacus ready /);
    void proc.stdin.end();
    expect(await proc.exited).toBe(0);
  });

  test("with ABACUS_SIDECAR=1 the server exits when its parent is killed with SIGKILL", async () => {
    const port = freePort();
    const env = isolatedEnv(port, { ABACUS_SIDECAR: "1" });
    // The intermediate parent owns the server's stdin pipe, and never closes it itself.
    const parentSrc = `
      const p = Bun.spawn([process.execPath, ${JSON.stringify(MAIN)}], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
      const r = p.stdout.getReader(); const d = new TextDecoder(); let b = "";
      while (!b.includes("abacus ready")) { const { done, value } = await r.read(); if (done) process.exit(1); b += d.decode(value); }
      console.log("pid " + p.pid);
      setInterval(() => {}, 1000);
    `;
    const parent = Bun.spawn([process.execPath, "-e", parentSrc], { env, stdout: "pipe", stderr: "pipe" });
    cleanups.push(() => parent.kill("SIGKILL"));
    const pid = Number((await waitForLine(parent.stdout, /^pid \d+/)).slice(4));
    cleanups.push(() => {
      if (alive(pid)) process.kill(pid, "SIGKILL");
    });
    expect(alive(pid)).toBe(true);
    parent.kill("SIGKILL");
    await until(() => !alive(pid));
  });

  test("with ABACUS_SIDECAR=1 a beadsDir without .beads exits before the ready line, naming it and the config", async () => {
    const { env, beadsDir } = isolated(freePort(), { ABACUS_SIDECAR: "1" }, { beads: false });
    const { code, stdout, stderr } = await runToExit(env);
    expect(code).toBe(1);
    expect(stdout).not.toContain("abacus ready");
    expect(stderr).toBe(
      `abacus: cannot read beads\n${beadsDir} has no .beads directory; beadsDir must be the directory ` +
        `that holds .beads\n(config: ~/config.json)\n`,
    );
  });

  test("with ABACUS_SIDECAR=1 a missing bd exits before the ready line, showing the PATH it searched", async () => {
    const { code, stdout, stderr } = await runToExit(isolatedEnv(freePort(), { ABACUS_SIDECAR: "1" }, { bd: false }));
    expect(code).toBe(1);
    expect(stdout).not.toContain("abacus ready");
    expect(stderr).toStartWith("abacus: cannot read beads\ncannot run bd (");
    expect(stderr).toContain("PATH is /usr/bin:/bin\n");
  });

  test("with ABACUS_SIDECAR=1 a relative beadsDir is a config error", async () => {
    const env = isolatedEnv(freePort(), { ABACUS_SIDECAR: "1" }, { config: { beadsDir: "beads" } });
    const { code, stderr } = await runToExit(env);
    expect(code).toBe(1);
    expect(stderr).toStartWith("abacus: invalid configuration\n~/config.json: beadsDir must be an absolute path");
  });

  test("without ABACUS_SIDECAR a beadsDir without .beads still starts (the board shows the sync error)", async () => {
    const port = freePort();
    const proc = Bun.spawn([process.execPath, MAIN], {
      env: isolatedEnv(port, {}, { beads: false, bd: false }),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    cleanups.push(() => proc.kill("SIGKILL"));
    await waitForLine(proc.stdout, /^abacus ready /);
  });

  test("a port already in use gives one stderr line and a non-zero exit", async () => {
    const holder = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
    cleanups.push(() => void holder.stop(true));
    const port = holder.port ?? 0;
    const proc = Bun.spawn([process.execPath, MAIN], {
      env: isolatedEnv(port),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    cleanups.push(() => proc.kill("SIGKILL"));
    const [code, err] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    expect(code).not.toBe(0);
    expect(err).toBe(`port ${port} is already in use\n`);
  });
});
