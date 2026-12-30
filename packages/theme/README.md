# @snaglet/theme

Snaglet's color theme as data. It holds the default theme, a dark palette, and ships it in the forms an app needs: a JavaScript
module, a CSS stylesheet and a Sass partial. It has no runtime dependencies.

Snaglet's UI loads its whole color layer from this package, its server resets themes to it, and the
Snaglet website uses the JavaScript module to generate brand images.

## Token keys

Each key is a theme color: the key of a saved theme, of the `change_color_theme` tool and of the
Theme view, and the CSS custom property that paints it (`--<key>`).

The keys are `THEME_TOKEN_KEYS` and their default values are `defaultTheme`, both in
`src/index.ts`. `themeTokenInfo` gives each key its label, what it paints and
its section in the Theme view.

`themeDefaults(colors)` uses the workspace's background and text colors to detect a light
palette. On light palettes, unset file and folder colors use darker defaults.
Saved colors take precedence.

The built `theme.css` and `tokens.scss` also declare the tokens derived from the palette (`--on-selected`,
`--accent-on-selected`, `--hover-mix`, `--hover-mix-soft` and `color-scheme`) and every `--color-*`
role the app paints with (`--color-background`, `--color-text`, `--color-primary`,
`--color-on-selected`, …).

## Use it

```ts
import { defaultTheme, DEFAULT_THEME_NAME, THEME_TOKEN_KEYS } from '@snaglet/theme';

defaultTheme.background; // a '#rrggbb' string
```

The build also writes `theme.css` and `tokens.scss` to `dist/theme`. The
desktop UI loads `tokens.scss` as `@snaglet/theme/tokens.scss` through an alias
in its Vite config:

```scss
@use 'sass:map';
@use '@snaglet/theme/tokens.scss' as theme; // emits the :root block once

.swatch {
  background: map.get(theme.$default-theme, 'detail');
}
```

To render either file in code, import `renderThemeCss` or `renderTokensScss`
from `@snaglet/theme/stylesheet`.

The module also exports `fixedColors` (the colors a saved theme cannot change),
`deriveThemeTokens(palette)`, the derived tokens for any palette, and the
contrast helpers it uses (`contrastRatio`, `relativeLuminance`, `mixHex`).

## How it is generated

The single source is `src/index.ts` (every color value and the derivations) with `src/stylesheet.ts`
(the color roles). The build writes everything to `dist/theme`, which is not committed: the
JavaScript and declarations, `theme.css`, `tokens.scss`, and `defaultTheme.json` for the desktop
shell.

```bash
pnpm --filter @snaglet/theme build   # compile and write the stylesheets and JSON
pnpm --filter @snaglet/theme dev     # rewrite the stylesheets and JSON when src/ changes
```

`pnpm dev` runs the watcher, and the UI's `dev` and `build` scripts run the build first.
