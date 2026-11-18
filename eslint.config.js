// ESLint checks code quality only. Prettier owns all formatting: eslint-config-prettier
// (and the Svelte plugin's prettier preset) come last and switch off every rule that
// overlaps with it. `bun run lint` also runs eslint-config-prettier's conflict checker.
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import ts from "typescript-eslint";

const runtimeOnly = "Runtime-specific; only src/server/main.ts may use it. Add it to the Runtime interface.";

export default ts.config(
  { ignores: ["node_modules/", "dist/", "prototype/", "src/server/generated/", ".claude/", "src-tauri/"] },
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: [".svelte"] } },
  },
  {
    // Portability guard: see README. test/portability.test.ts enforces the same rule.
    files: ["src/**"],
    ignores: ["src/server/main.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ regex: "^(node|bun):", message: runtimeOnly }] }],
      "no-restricted-globals": [
        "error",
        { name: "Bun", message: runtimeOnly },
        { name: "process", message: runtimeOnly },
      ],
    },
  },
  prettier,
  svelte.configs.prettier,
);
