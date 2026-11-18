// A throwaway, synthetic bd database for fixtures and integration tests. It
// never touches a real database: it lives in a fresh temp dir, with git and bd
// identity isolated from the user's own config.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface ScratchDb {
  dir: string;
  env: Record<string, string>;
  /** Run bd in the database; returns its exit code and raw output. */
  bd(...args: string[]): { code: number; stdout: string; stderr: string };
  /** Run bd and parse its JSON stdout; throws on failure. */
  json<T = unknown>(...args: string[]): T;
  remove(): void;
}

export function hasBd(): boolean {
  return Bun.which(process.env.ABACUS_BD ?? "bd") !== null;
}

export function createScratchDb(prefix = "demo"): ScratchDb {
  const root = mkdtempSync(join(tmpdir(), "abacus-bd-"));
  const dir = join(root, "db");
  const gitconfig = join(root, "gitconfig");
  writeFileSync(gitconfig, "[user]\n\tname = tester\n\temail = tester@example.com\n");
  const env: Record<string, string> = {
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: "1",
    BEADS_ACTOR: "tester",
    BD_NON_INTERACTIVE: "1",
    NO_COLOR: "1",
  };
  const bin = process.env.ABACUS_BD ?? "bd";
  const run = (cwd: string, args: string[]) => {
    const p = Bun.spawnSync([bin, ...args], { cwd, env: { ...process.env, ...env }, stdin: "ignore" });
    return { code: p.exitCode ?? -1, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
  };
  Bun.spawnSync(["mkdir", "-p", dir]);
  const init = run(dir, ["init", "-p", prefix, "-q", "--skip-agents", "--skip-hooks", "--non-interactive"]);
  if (init.code !== 0) throw new Error(`bd init failed: ${init.stderr || init.stdout}`);
  const db: ScratchDb = {
    dir,
    env,
    bd: (...args) => run(dir, args),
    json<T>(...args: string[]): T {
      const res = run(dir, args);
      if (res.code !== 0) throw new Error(`bd ${args.join(" ")} failed: ${res.stdout}${res.stderr}`);
      return JSON.parse(res.stdout) as T;
    },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
  db.json("config", "set", "status.custom", "review:wip", "--json");
  return db;
}

/** Create a bead and return its id. */
export function create(db: ScratchDb, title: string, ...flags: string[]): string {
  return db.json<{ id: string }>("create", title, ...flags, "--json").id;
}

/**
 * Seed a small but varied graph: an epic with children, buckets, free labels,
 * blocks/related deps, text fields, dates, an assignee, a closed bead, a
 * custom-status bead and a bead without a bucket.
 */
export function seed(db: ScratchDb) {
  const epic = create(db, "Plant a garden", "-t", "epic", "-l", "b-home", "-d", "Spring project");
  const seeds = create(
    db,
    "Buy seeds",
    "--parent",
    epic,
    "-p",
    "1",
    "-l",
    "b-home,shopping",
    "-a",
    "alex",
    "-d",
    "Tomatoes and **basil**",
    "--design",
    "Raised beds",
    "--acceptance",
    "Seeds bought",
    "--notes",
    "Check the shop",
    "--due",
    "2026-12-01",
  );
  const plant = create(db, "Plant seeds", "--parent", epic, "-l", "b-home", "--deps", seeds);
  const report = create(db, "Write report", "-p", "0", "-l", "b-work", "--external-ref", "tracker-abc12");
  const review = create(db, "In review thing", "-s", "review", "-l", "b-work");
  const done = create(db, "Done thing", "-l", "b-work");
  db.json("close", done, "--reason=finished", "--json");
  const later = create(db, "Someday thing", "-l", "b-home", "--defer", "2027-01-15");
  const loose = create(db, "No bucket yet", "-t", "bug");
  db.json("dep", "add", report, `--depends-on=${review}`, "--type=related", "--json");
  return { epic, seeds, plant, report, review, done, later, loose };
}
