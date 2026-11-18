// tauri icon writes every platform's icons (iOS, Android, Windows Store tiles); keep only the ones tauri.conf.json bundles.
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const iconsDir = join(root, "src-tauri/icons");
const KEEP = ["32x32.png", "128x128.png", "128x128@2x.png", "icon.icns", "icon.png"];

const out = await mkdtemp(join(tmpdir(), "abacus-icon-"));
try {
  const proc = Bun.spawn(["bunx", "tauri", "icon", join(iconsDir, "app-icon.svg"), "--output", out], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
  for (const name of KEEP) await copyFile(join(out, name), join(iconsDir, name));
  console.log(`wrote ${KEEP.join(", ")} to src-tauri/icons`);
} finally {
  await rm(out, { recursive: true, force: true });
}
