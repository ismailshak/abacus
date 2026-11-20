import pkg from "../../package.json";

/** The commit this binary was built from (`-dirty` with uncommitted changes), baked in by scripts/build.ts. */
declare const __ABACUS_COMMIT__: string;

/** `dev` under `bun run dev` and in tests, where the build define is absent. */
export const COMMIT: string = typeof __ABACUS_COMMIT__ === "undefined" ? "dev" : __ABACUS_COMMIT__;

/** What users see: `0.1.0 - 1096463`, `0.1.0 - 1096463-dirty` or `0.1.0 - dev`. */
export const buildLabel = (version: string, commit: string): string => `${version} - ${commit}`;

export const BUILD = { version: pkg.version, commit: COMMIT, build: buildLabel(pkg.version, COMMIT) };
