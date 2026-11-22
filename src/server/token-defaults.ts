const DIMMED_TIP_TEXT = "color-mix(in srgb, var(--toast-text) 70%, transparent)";

/**
 * The value a token gets when a theme does not set it. Every new token needs an entry here, built from older
 * tokens, that reproduces how the element looked before the token existed. This keeps older themes rendering the
 * same. See docs/theme.md, "Adding a token".
 */
export const TOKEN_DEFAULTS: Readonly<Record<string, string>> = {
  "font-prose": "var(--font-ui)",
  "tip-title-text": "var(--toast-text)",
  "tip-label-text": DIMMED_TIP_TEXT,
  "tip-id-text": DIMMED_TIP_TEXT,
};
