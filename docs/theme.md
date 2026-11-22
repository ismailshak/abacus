# Themes

The built-in themes are in `themes/`. Your own themes and overrides go in `~/.config/abacus/themes/<name>.json`.

## Choosing a theme

`theme` in `config.json` sets the default theme. `colorScheme` sets the default colour scheme: `system` (follows `prefers-color-scheme`), `light` or `dark`. The built-in default theme is `abacus`. `default` is an alias for it in `config.json` and in the cookie. To override it, name your file `abacus.json`. A `default.json` can't be used: the switcher lists it, but selecting it applies `abacus`.

Each browser can pick its own theme and scheme from the theme switcher (the palette button in the top bar, or `t`), with no restart. `T` cycles light, dark and system and briefly names the result. For System it also shows whether that is light or dark.

In the switcher, "Default" means the value in `config.json` and "this browser" means the switcher's choice. Picking the theme marked default clears the browser's choice, as does **Use default** in the settings modal.

## Overriding a built-in theme

A local file with the same name as a built-in is merged over that built-in. It only needs the keys it changes, and it can use the built-in's palette. This `iceberg.json` changes Iceberg's accent in both schemes:

```json
{
  "tokens": { "accent": "$l-cyan" },
  "dark": { "accent": "$d-cyan" }
}
```

`palette`, `tokens` and `dark` merge key by key. `fonts` replaces the built-in's list.

A built-in's `dark` value still applies when you change only the light value. Set both to change both.

The override gets the built-in's value for any token it doesn't set, including tokens added in later versions. If you change a background such as `toast-bg`, check the text colours used on it.

## Writing a theme

A file with a new name is a new theme. It needs a `name`, a `palette` and `tokens`. `schemas/theme.schema.json` describes the format.

```json
{
  "name": "My theme",
  "palette": { "ink": "#141417", "paper": "#f6f6f7" },
  "tokens": { "color-scheme": "light", "surface": "$paper", "text": "$ink" },
  "dark": { "color-scheme": "dark", "surface": "$ink", "text": "$paper" }
}
```

- `palette` holds named values.
- `tokens` holds the light values. A value is literal CSS or `$name` for a palette entry. Literal CSS can use other tokens, as in `var(--toast-text)`.
- `dark` holds the tokens that differ in dark. Without it, dark uses the light values.

Token and palette names must match `[A-Za-z][A-Za-z0-9-]*`. Values may not contain `; { } < >` or newlines. Custom tokens are allowed.

### Missing tokens

- A token listed in `src/server/token-defaults.ts` gets the default from that file. These defaults use the theme's own tokens, so an older theme keeps its look when abacus adds a token.
- Any other token gets its value from `abacus`. If the theme is the configured default, a startup warning names these tokens.

### Tokens

`themes/abacus.json` has an example value for each.

| Group                | Tokens                                                                                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour scheme        | `color-scheme`                                                                                                                                                                      |
| Surfaces             | `surface`, `surface-sunken`, `surface-raised`, `surface-overlay`, `surface-side`, `surface-selected`                                                                                |
| Chrome               | `chrome-bg`, `chrome-text`, `chrome-muted`, `chrome-border`                                                                                                                         |
| Text and lines       | `text`, `text-muted`, `text-subtle`, `text-on-accent`, `border`, `border-strong`, `card-hover-border`                                                                               |
| Accent and state     | `accent`, `accent-hover`, `accent-line`, `accent-subtle`, `focus`, `danger-text`, `warning-text`, `text-on-danger`, `scrim`                                                         |
| Toasts and tooltips  | `toast-bg`, `toast-text` (both also colour tooltips), `tip-title-text`, `tip-label-text`, `tip-id-text`, `tip-size`                                                                 |
| Shadows              | `shadow-raised`, `shadow-drag`, `shadow-overlay`                                                                                                                                    |
| Priorities and lanes | `priority-0` to `priority-4`, `lane-backlog`, `lane-progress`, `lane-review`, `lane-done`, `lane-rule-width`                                                                        |
| Issue types          | `type-feature`, `type-spike`                                                                                                                                                        |
| Links                | `rel-blocker`, `rel-blocked`, `rel-related` (dependency links), `external-ref-text` (a card's external ref marker)                                                                  |
| Epic tags            | `epic-saturation`, `epic-lightness` (the hue comes from hashing the epic name), `epic-text-dark`, `epic-text-light` (whichever contrasts more is used)                              |
| Type                 | `font-ui`, `font-prose` (a bead's text in the modal), `font-mono`, `font-label`, `label-transform`, `label-tracking`, `label-size`, `label-weight`, `title-weight`, `strong-weight` |
| Shape and motion     | `radius`, `radius-card`, `radius-control`, `radius-pill`, `radius-tag`, `radius-dot`, `dur-fast`, `dur-med`, `ease-out`                                                             |

### Fonts

Fonts go in the `fonts` array. A string is an `@import` stylesheet URL. An object declares an `@font-face` with `family`, optional `weight`, `style` and `display`, and one of:

- `src`: an http or https URL.
- `file`: the name of a font file next to the theme in `~/.config/abacus/themes/`, served at `/theme-fonts/<theme>/<file>`. Only local files can use it. A missing file logs a warning and the font stack falls back.

## How themes are served

At startup the server loads and validates the built-in and local themes. An invalid local file is skipped with a warning, along with the built-in it overrides. An invalid configured theme stops startup.

`/theme.css` serves the tokens as custom properties on `:root`, plus `color-scheme`. Dark values are emitted only where they differ from light. The theme and the scheme each come from the first valid value of:

1. The `?theme=` or `?scheme=` query parameter.
2. The `abacus-theme` or `abacus-scheme` cookie, which the switcher sets for a year on path `/`. Choosing the default clears it.
3. `config.json`.

`GET /api/themes` lists the available themes: `{ themes: [{ name, label, source }], defaultTheme, defaultScheme }`.

## Adding a token

Adding a token must not change how existing themes look.

1. Add it to `TOKEN_DEFAULTS` in `src/server/token-defaults.ts`. The default reproduces how the element looked before, using tokens that have no default themselves.
2. Set it in every built-in theme, and in `dark` where that differs.
3. Use it as `var(--name)`, with no fallback in the component.
4. Add it to the table above.

Renaming or removing a token is a breaking change.
