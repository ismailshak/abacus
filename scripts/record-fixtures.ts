// Records bd's JSON output from a synthetic scratch database into
// test/fixtures/bd-<version>/ so the normalization tests notice when bd
// changes shape. Run after upgrading bd: `bun scripts/record-fixtures.ts`.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createScratchDb, create, seed } from "../test/support/scratch-db.ts";

const db = createScratchDb("demo");
try {
  const version = /(\d+\.\d+\.\d+)/.exec(db.bd("version").stdout)?.[1] ?? "unknown";
  const out = join(import.meta.dir, "../test/fixtures", `bd-${version}`);
  mkdirSync(out, { recursive: true });
  const ids = seed(db);
  const record = (name: string, ...args: string[]) => {
    const res = db.bd(...args);
    const scrub = (s: string) => s.replaceAll(db.dir, "<db>");
    writeFileSync(
      join(out, `${name}.json`),
      JSON.stringify({ args, code: res.code, stdout: scrub(res.stdout), stderr: scrub(res.stderr) }, null, 2) + "\n",
    );
    console.log(`${name}: exit ${res.code}`);
  };

  record("list", "list", "--all", "-n", "0", "--json");
  record("list-one", "list", "--all", "--id", ids.seeds, "-n", "0", "--json");
  record("statuses", "statuses", "--json");
  record("update", "update", ids.plant, "--priority=1", "--add-label=extra", "--json");
  record("claim", "update", ids.plant, "--claim", "--json");
  record("claim-refused", "update", ids.seeds, "--claim", "--json");
  record("close-blocked", "close", ids.plant, "--json");
  record("close", "close", ids.report, "--reason=done", "--json");
  record("reopen", "reopen", ids.report, "--json");
  record("dep-add", "dep", "add", ids.plant, `--depends-on=${ids.report}`, "--type=blocks", "--json");
  record("dep-remove", "dep", "remove", ids.plant, ids.report, "--json");
  record("update-missing", "update", "demo-nope", "--priority=1", "--json");
  const a = create(db, "Delete me");
  const b = create(db, "Delete me too");
  const c = create(db, "And me");
  record("delete-one", "delete", a, "--force", "--json");
  record("delete-many", "delete", b, c, "--force", "--json");
} finally {
  db.remove();
}
