// Build Abacus.app and install it to /Applications, replacing the old copy. A running copy is quit first
// (the normal Cmd+Q path, so the server drains) and reopened afterwards.
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const conf = (await Bun.file(join(root, "src-tauri/tauri.conf.json")).json()) as {
  productName: string;
  identifier: string;
};
const built = join(root, `src-tauri/target.noindex/release/bundle/macos/${conf.productName}.app`);
const installed = `/Applications/${conf.productName}.app`;

async function run(cmd: string[]): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(cmd, { cwd: root, stdout: "pipe", stderr: "inherit" });
  const out = await new Response(proc.stdout).text();
  return { code: await proc.exited, out: out.trim() };
}

async function step(cmd: string[]): Promise<void> {
  const proc = Bun.spawn(cmd, { cwd: root, stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

const isRunning = async () =>
  (await run(["osascript", "-e", `application id "${conf.identifier}" is running`])).out === "true";

await step(["bun", "run", "app:build"]);
if (!existsSync(built)) {
  console.error(`app:build finished but ${built} is missing`);
  process.exit(1);
}

const wasRunning = await isRunning();
if (wasRunning) {
  console.log(`quitting the running ${conf.productName}`);
  await step(["osascript", "-e", `tell application id "${conf.identifier}" to quit`]);
  for (let i = 0; i < 50 && (await isRunning()); i++) await Bun.sleep(100);
  if (await isRunning()) {
    console.error(`${conf.productName} didn't quit within 5s; quit it and run app:install again`);
    process.exit(1);
  }
}

await rm(installed, { recursive: true, force: true });
// ditto keeps the bundle's symlinks, extended attributes and code signature intact.
await step(["ditto", built, installed]);
console.log(`installed ${installed}`);
if (wasRunning) await step(["open", installed]);
