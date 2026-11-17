import defaultTheme from "../../themes/default.json";

/** Built-in themes, bundled into the binary. Add a themes/<name>.json and register it here. */
export const BUILTIN_THEMES: Record<string, unknown> = {
  default: defaultTheme,
};
