import { describe, expect, test } from "bun:test";
import Ajv from "ajv";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import themeSchema from "../schemas/theme.schema.json";
import { loadConfig } from "../src/server/config.ts";
import { buildTheme, resolveTokens } from "../src/server/theme.ts";
import { TOKEN_DEFAULTS } from "../src/server/token-defaults.ts";
import type { Theme } from "../src/shared/types.ts";
import { fakeRuntime } from "./support/fakes.ts";

/** A small inline stand-in for the built-in default theme: logic tests never read themes/*.json. */
const fallback: Theme = {
  name: "Fallback",
  palette: { ink: "#101010", paper: "#f0f0f0", night: "#0a0a0a", blue: "#0000ee", sky: "#8888ff" },
  tokens: { surface: "$paper", text: "$ink", accent: "$blue", "priority-0": "#ff0000", "color-scheme": "light" },
  dark: { surface: "$night", accent: "$sky", "color-scheme": "dark" },
};

const withoutDark = (t: Theme): Theme => {
  const copy = { ...t };
  delete copy.dark;
  return copy;
};

const mine: Theme = {
  name: "Mine",
  palette: { ink: "#111111", paper: "#fafafa", night: "#000001" },
  tokens: { surface: "$paper", text: "$ink", "color-scheme": "light", "custom-extra": "3px" },
  dark: { surface: "$night", "color-scheme": "dark" },
};

describe("resolveTokens", () => {
  test("a complete theme resolves palette references and warns about nothing", () => {
    const full: Theme = { ...fallback, name: "Full" };
    const r = resolveTokens(full, fallback);
    expect(r.warnings).toEqual([]);
    expect(r.light["surface"]).toBe("#f0f0f0");
    expect(r.dark?.["surface"]).toBe("#0a0a0a");
  });

  test("missing tokens come from the default theme and are named in one warning", () => {
    const r = resolveTokens(mine, fallback);
    expect(r.light["surface"]).toBe("#fafafa");
    expect(r.light["accent"]).toBe("#0000ee");
    const warning = r.warnings.find((w) => w.includes("missing tokens"));
    expect(warning).toContain('theme "Mine"');
    expect(warning).toContain("accent");
    expect(warning).toContain("priority-0");
    expect(warning).not.toContain("surface,");
  });

  test("filled tokens keep the default theme's dark value; own tokens inherit light", () => {
    const r = resolveTokens(mine, fallback);
    expect(r.dark?.["surface"]).toBe("#000001");
    expect(r.dark?.["accent"]).toBe("#8888ff");
    expect(r.dark).not.toHaveProperty("text");
    expect(r.dark).not.toHaveProperty("custom-extra");
  });

  test("a theme's own token with no dark value is not overridden by the default's dark value", () => {
    const r = resolveTokens({ ...mine, tokens: { ...mine.tokens, accent: "#ff0000" } }, fallback);
    expect(r.light["accent"]).toBe("#ff0000");
    expect(r.dark).not.toHaveProperty("accent");
  });

  describe("a token that has a default", () => {
    const names = Object.keys(TOKEN_DEFAULTS);
    const set = Object.fromEntries(names.map((name) => [name, "$blue"]));
    const setInDark = Object.fromEntries(names.map((name) => [name, "$sky"]));
    const withValues: Theme = {
      ...fallback,
      tokens: { ...fallback.tokens, ...set },
      dark: { ...fallback.dark, ...setInDark },
    };

    test("a theme that omits it gets the default in light and dark, with no warning", () => {
      const r = resolveTokens({ ...fallback, name: "Older" }, withValues);
      expect(r.light).toMatchObject(TOKEN_DEFAULTS);
      for (const name of names) expect(r.dark).not.toHaveProperty(name);
      expect(r.warnings).toEqual([]);
    });

    test("a theme's own light and dark values replace the default", () => {
      const r = resolveTokens(withValues, fallback);
      for (const name of names) {
        expect(r.light[name]).toBe("#0000ee");
        expect(r.dark?.[name]).toBe("#8888ff");
      }
    });

    test("a theme that sets it only in dark gets the default in light", () => {
      const r = resolveTokens({ ...fallback, dark: { ...fallback.dark, ...setInDark } }, fallback);
      expect(r.light).toMatchObject(TOKEN_DEFAULTS);
      for (const name of names) expect(r.dark?.[name]).toBe("#8888ff");
    });

    test("an unknown palette reference gets the default", () => {
      const name = names[0]!;
      const r = resolveTokens({ ...fallback, tokens: { ...fallback.tokens, [name]: "$nope" } }, withValues);
      expect(r.light[name]).toBe(TOKEN_DEFAULTS[name]!);
      expect(r.warnings.join("\n")).toContain(`${name} ($nope)`);
    });
  });

  test("an unknown palette reference falls back to the default and is reported", () => {
    const r = resolveTokens({ ...mine, tokens: { ...mine.tokens, text: "$nope" } }, fallback);
    expect(r.light["text"]).toBe("#101010");
    expect(r.warnings.join("\n")).toContain("text ($nope)");
  });

  test("no dark values: dark is null with a warning", () => {
    const r = resolveTokens(withoutDark(mine), fallback);
    expect(r.dark).toBeNull();
    expect(r.warnings.join("\n")).toContain('no "dark" values');
  });
});

describe("buildTheme", () => {
  test("light: only :root; color-scheme is a property, other tokens are custom properties", () => {
    const { css } = buildTheme(mine, fallback, "light", null, "mine");
    expect(css).toContain("--surface: #fafafa;");
    expect(css).toContain("  color-scheme: light;");
    expect(css).toContain("--custom-extra: 3px;");
    expect(css).not.toContain("@media");
    expect(css).not.toContain("#000001");
  });

  test("system: dark values only inside a prefers-color-scheme media query", () => {
    const { css } = buildTheme(mine, fallback, "system", null, "mine");
    const [light, dark] = css.split("@media (prefers-color-scheme: dark)");
    expect(light).toContain("--surface: #fafafa;");
    expect(light).not.toContain("#000001");
    expect(dark).toContain("--surface: #000001;");
    expect(dark).toContain("color-scheme: dark;");
    expect(dark).not.toContain("--text:");
  });

  test("dark: one :root block with dark merged over light, no media query", () => {
    const { css } = buildTheme(mine, fallback, "dark", null, "mine");
    expect(css).not.toContain("@media");
    expect(css).toContain("--surface: #000001;");
    expect(css).toContain("--text: #111111;");
    expect(css.match(/:root \{/g)).toHaveLength(1);
  });

  test("a theme without dark values ignores colorScheme dark", () => {
    const { css } = buildTheme(withoutDark(mine), fallback, "dark", null, "mine");
    expect(css).toContain("--surface: #fafafa;");
  });

  test("fonts: URL imports first, then faces for local files and URLs", () => {
    const theme: Theme = {
      ...mine,
      fonts: [
        { family: "Local", weight: 600, file: "Local-Semibold.woff2" },
        { family: "Remote", src: "https://example.com/r.woff2", style: "italic", display: "block" },
        "https://example.com/fonts.css",
      ],
    };
    const { css, warnings } = buildTheme(theme, fallback, "light", new Set(["Local-Semibold.woff2"]), "mine");
    expect(warnings.filter((w) => w.includes('font "'))).toEqual([]);
    expect(css.startsWith('@import url("https://example.com/fonts.css");')).toBe(true);
    expect(css).toContain('src: url("/theme-fonts/mine/Local-Semibold.woff2") format("woff2");');
    expect(css).toContain("font-weight: 600;");
    expect(css).toContain('src: url("https://example.com/r.woff2");');
    expect(css).toContain("font-style: italic;");
    expect(css).toContain("font-display: block;");
    expect(css).toContain("font-display: swap;");
  });

  test("a missing font file is skipped with a warning; the rest still builds", () => {
    const theme: Theme = { ...mine, fonts: [{ family: "Gone", file: "Gone.woff2" }] };
    const { css, warnings } = buildTheme(theme, fallback, "light", new Set(), "mine");
    expect(css).not.toContain("@font-face");
    expect(warnings.join("\n")).toContain("file Gone.woff2 not found next to the theme file");
    expect(css).toContain("--surface");
  });

  test("built-in themes cannot use local font files; a font needs exactly one source", () => {
    const warnings = buildTheme(
      { ...mine, fonts: [{ family: "A", file: "A.woff2" }, { family: "B" }] },
      fallback,
      "light",
      null,
      "mine",
    ).warnings.join("\n");
    expect(warnings).toContain("only local themes support");
    expect(warnings).toContain('needs exactly one of "file" or "src"');
  });
});

describe("theme schema", () => {
  const validate = new Ajv({ allErrors: true }).compile(themeSchema);
  const ok = (t: unknown) => validate(t) === true;

  test("rejects values and names that could break out of the stylesheet", () => {
    expect(ok({ ...mine, tokens: { surface: "red; } body { display: none" } })).toBe(false);
    expect(ok({ ...mine, tokens: { "a b": "red" } })).toBe(false);
    expect(ok({ ...mine, palette: { "x}": "red" } })).toBe(false);
    expect(ok({ ...mine, fonts: [{ family: "A", file: "../x.woff2" }] })).toBe(false);
    expect(ok({ ...mine, fonts: [{ family: "A", file: "dir/x.woff2" }] })).toBe(false);
    expect(ok({ ...mine, fonts: [{ family: "A", src: "javascript:alert(1)" }] })).toBe(false);
  });

  test("accepts quoted font stacks and rgba values", () => {
    expect(
      ok({ ...mine, tokens: { "font-ui": '"Suisse Intl", system-ui, sans-serif', scrim: "rgba(0, 0, 0, 0.3)" } }),
    ).toBe(true);
  });
});

// The tokens from before src/server/token-defaults.ts existed. A theme without one gets Abacus's value.
// Don't add to this list: a new token needs an entry in TOKEN_DEFAULTS, so that older themes keep their look.
const TOKENS_WITHOUT_DEFAULT = [
  "color-scheme",
  "surface",
  "surface-sunken",
  "surface-raised",
  "surface-overlay",
  "surface-side",
  "surface-selected",
  "chrome-bg",
  "chrome-text",
  "chrome-muted",
  "chrome-border",
  "text",
  "text-muted",
  "text-subtle",
  "text-on-accent",
  "border",
  "border-strong",
  "card-hover-border",
  "accent",
  "accent-hover",
  "accent-line",
  "accent-subtle",
  "focus",
  "danger-text",
  "warning-text",
  "type-feature",
  "type-spike",
  "text-on-danger",
  "toast-bg",
  "toast-text",
  "scrim",
  "shadow-raised",
  "shadow-drag",
  "shadow-overlay",
  "priority-0",
  "priority-1",
  "priority-2",
  "priority-3",
  "priority-4",
  "rel-blocker",
  "rel-blocked",
  "rel-related",
  "external-ref-text",
  "lane-backlog",
  "lane-progress",
  "lane-review",
  "lane-done",
  "lane-rule-width",
  "epic-saturation",
  "epic-lightness",
  "epic-text-dark",
  "epic-text-light",
  "font-ui",
  "font-mono",
  "font-label",
  "label-transform",
  "label-tracking",
  "label-size",
  "tip-size",
  "label-weight",
  "title-weight",
  "strong-weight",
  "radius",
  "radius-card",
  "radius-control",
  "radius-pill",
  "radius-tag",
  "radius-dot",
  "dur-fast",
  "dur-med",
  "ease-out",
];

describe("TOKEN_DEFAULTS", () => {
  test("every default refers only to tokens that have no default", () => {
    for (const value of Object.values(TOKEN_DEFAULTS)) {
      expect(value).not.toStartWith("$");
      for (const [, name] of value.matchAll(/var\(\s*--([\w-]+)/g)) expect(TOKENS_WITHOUT_DEFAULT).toContain(name!);
    }
  });

  test("no default is given to a token from the list without defaults", () => {
    expect(TOKENS_WITHOUT_DEFAULT.filter((name) => Object.hasOwn(TOKEN_DEFAULTS, name))).toEqual([]);
  });
});

// These read the real files in themes/. They fail only when a theme file is wrong, never because a colour changed.
describe("data lint: themes/*.json", () => {
  const dir = join(import.meta.dir, "../themes");
  const load = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8")) as Theme;
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const themes = files.map((f) => [f, load(f)] as const);
  const defaultTheme = load("abacus.json");
  const validate = new Ajv({ allErrors: true }).compile(themeSchema);

  test("themes/ is not empty", () => {
    expect(files).toContain("abacus.json");
  });

  test.each(themes)("%s matches the theme schema", (_f, theme) => {
    expect(validate(theme)).toBe(true);
  });

  test("every token in abacus.json is in TOKENS_WITHOUT_DEFAULT or TOKEN_DEFAULTS", () => {
    const known = new Set([...TOKENS_WITHOUT_DEFAULT, ...Object.keys(TOKEN_DEFAULTS)]);
    const used = [...Object.keys(defaultTheme.tokens), ...Object.keys(defaultTheme.dark ?? {})];
    expect(used.filter((name) => !known.has(name))).toEqual([]);
  });

  test.each(themes)("%s sets every token itself, including those that have defaults", (_f, theme) => {
    const all = [...TOKENS_WITHOUT_DEFAULT, ...Object.keys(TOKEN_DEFAULTS)];
    expect(all.filter((name) => !Object.hasOwn(theme.tokens, name))).toEqual([]);
  });

  test.each(themes)("%s resolves light and dark with no warnings", (_f, theme) => {
    expect(resolveTokens(theme, defaultTheme).warnings).toEqual([]);
  });

  test("warning-text reaches WCAG AA (4.5:1) on every surface, light and dark", () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const [r, g, b] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    for (const [, theme] of themes) {
      const { light, dark } = resolveTokens(theme, defaultTheme);
      for (const values of [light, dark ?? light]) {
        for (const surface of ["surface", "surface-raised", "surface-sunken"]) {
          expect(ratio(values["warning-text"]!, values[surface]!)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  test("the default config loads its theme without warnings", async () => {
    const { themeBundle } = await loadConfig(fakeRuntime());
    expect(themeBundle.warnings).toEqual([]);
  });
});

describe("loadConfig theme bundle", () => {
  const HOME = "/home/t";
  const dir = `${HOME}/.config/abacus/themes`;
  const local = (files: Record<string, string>, bin: Record<string, number[]> = {}) =>
    fakeRuntime({
      homeDir: () => HOME,
      readTextFile: async (p) => files[p] ?? null,
      readFile: async (p) => (bin[p] ? new Uint8Array(bin[p]) : null),
    });

  test("honours colorScheme from config and reports gaps", async () => {
    const rt = local({
      [`${HOME}/.config/abacus/config.json`]: JSON.stringify({ theme: "mine", colorScheme: "dark" }),
      [`${dir}/mine.json`]: JSON.stringify(mine),
    });
    const { themeBundle } = await loadConfig(rt);
    expect(themeBundle.css).toContain("--surface: #000001;");
    expect(themeBundle.css).not.toContain("@media");
    expect(themeBundle.warnings.some((w) => w.includes("missing tokens"))).toBe(true);
  });

  test("reads font files that sit next to the local theme and warns about the absent ones", async () => {
    const rt = local(
      {
        [`${HOME}/.config/abacus/config.json`]: JSON.stringify({ theme: "mine" }),
        [`${dir}/mine.json`]: JSON.stringify({
          ...mine,
          fonts: [
            { family: "A", file: "A.woff2" },
            { family: "B", file: "B.woff2" },
          ],
        }),
      },
      { [`${dir}/A.woff2`]: [9] },
    );
    const { themeBundle } = await loadConfig(rt);
    expect([...themeBundle.fonts.keys()]).toEqual(["A.woff2"]);
    expect(themeBundle.warnings.join("\n")).toContain("file B.woff2 not found");
  });
});
