# Themes

The built-in themes are `abacus` (the default), `iceberg`, `neovim`, `night-owl` and `vscode`, in [`themes/`](../themes). Your own themes and your overrides of the built-ins go in `~/.config/abacus/themes/<name>.json`.

## Choosing a theme

`theme` in `config.json` sets the default theme. `colorScheme` sets the default colour scheme: `system` (follows the OS), `light` or `dark`.

Each browser can pick its own theme and scheme in the theme menu (the palette button in the top bar, or `t`), with no restart. `T` cycles through light, dark and system, and briefly shows which one you're on. For system, it also says whether that is currently light or dark.

In the menu, "Default" means the value in `config.json`, and "this browser" means the menu's own choice. Picking the theme marked default clears the browser's choice. So does **Use default** in Settings.

A URL can also force a theme or scheme with `?theme=<name>` and `?scheme=light|dark|system`. That beats the browser's choice, which beats `config.json`.

## Overriding a built-in theme

A file in your themes directory with the same name as a built-in is merged over that built-in. It only needs the keys it changes, and it can use the built-in's palette. This `iceberg.json` changes Iceberg's accent in both schemes:

```json
{
  "tokens": { "accent": "$l-cyan" },
  "dark": { "accent": "$d-cyan" }
}
```

- `palette`, `tokens` and `dark` merge key by key. `fonts` replaces the built-in's list.
- A built-in's `dark` value still applies when you change only the light value. To change both, set both.
- The override gets the built-in's value for any token it doesn't set, including tokens added in later versions.
- If you change a background such as `toast-bg`, check the text colours used on it.

## Writing a theme

A file with a new name is a new theme. It needs a `name`, a `palette` and `tokens`. [`schemas/theme.schema.json`](../schemas/theme.schema.json) describes the format, and you can reference it with `$schema` for editor validation.

```json
{
  "name": "My theme",
  "palette": { "ink": "#141417", "paper": "#f6f6f7" },
  "tokens": { "color-scheme": "light", "surface": "$paper", "text": "$ink" },
  "dark": { "color-scheme": "dark", "surface": "$ink", "text": "$paper" }
}
```

- `palette` holds named values.
- `tokens` holds the light values. A value is literal CSS, or `$name` for a palette entry. Literal CSS can use other tokens, as in `var(--toast-text)`.
- `dark` holds the tokens that differ in dark. Without it, dark uses the light values.

Token and palette names must match `[A-Za-z][A-Za-z0-9-]*`. Values may not contain `; { } < >` or newlines. You can add tokens of your own.

You don't have to set every token:

- Most tokens have a default worked out from your theme's other tokens (listed in [`src/server/token-defaults.ts`](../src/server/token-defaults.ts)), so a theme keeps its look when abacus adds tokens.
- Any other token you leave out comes from `abacus`. If your theme is the default in `config.json`, a startup warning names these tokens.

Load problems:

- **Invalid file:** skipped with a startup warning, along with the built-in it overrides.
- **Invalid configured default:** startup stops.

### Tokens

[`themes/abacus.json`](../themes/abacus.json) has an example value for each.

| Group                | Tokens                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour scheme        | `color-scheme`                                                                                                                                                                           |
| Surfaces             | `surface`, `surface-sunken`, `surface-raised`, `surface-overlay`, `surface-side`, `surface-selected`                                                                                     |
| Chrome               | `chrome-bg`, `chrome-text`, `chrome-muted`, `chrome-border`                                                                                                                              |
| Text and lines       | `text`, `text-muted`, `text-subtle`, `text-on-accent`, `border`, `border-strong`, `card-hover-border`                                                                                    |
| Accent and state     | `accent`, `accent-hover`, `accent-line`, `accent-subtle`, `focus`, `danger-text`, `warning-text`, `text-on-danger`, `scrim`                                                              |
| Toasts and tooltips  | `toast-bg`, `toast-text` (both also colour tooltips), `tip-title-text`, `tip-label-text`, `tip-id-text`, `tip-size`                                                                      |
| Shadows              | `shadow-raised`, `shadow-drag`, `shadow-overlay`                                                                                                                                         |
| Priorities and lanes | `priority-0` to `priority-4`, `lane-backlog`, `lane-progress`, `lane-review`, `lane-done` (`lane-<key>` for each lane key), `lane-rule-width`                                            |
| Issue types          | `type-feature`, `type-spike`                                                                                                                                                             |
| Links                | `rel-blocker`, `rel-blocked`, `rel-related` (dependency links), `external-ref-text` (a card's external ref marker)                                                                       |
| Epic tags            | `epic-saturation`, `epic-lightness` (the hue comes from hashing the epic name), `epic-text-dark`, `epic-text-light` (whichever contrasts more is used)                                   |
| Type                 | `font-ui`, `font-prose` (a bead's text in the bead modal), `font-mono`, `font-label`, `label-transform`, `label-tracking`, `label-size`, `label-weight`, `title-weight`, `strong-weight` |
| Shape and motion     | `radius`, `radius-card`, `radius-control`, `radius-pill`, `radius-tag`, `radius-dot`, `dur-fast`, `dur-med`, `ease-out`                                                                  |

### Fonts

Fonts go in the `fonts` array. Each entry is either:

- a string: a stylesheet URL to `@import`;
- an object: an `@font-face`, with `family`, optional `weight`, `style` and `display`, and one of:
  - `src`: an http or https URL;
  - `file`: the name of a font file next to the theme in `~/.config/abacus/themes/`. Only themes in that directory can use `file`. If the file is missing, a warning is logged and the font falls back to the next one in the stack.
