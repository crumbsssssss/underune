---
tags: [feature, themes, ui]
---
# Themes

Settings → Appearance offers five themes:

| Theme | Look | Logo | Screenshot |
|---|---|---|---|
| **Purple** (default) | the original dark purple and white | purple gem with a star | ![[20-home-panels.png]] |
| **Cherry Blossom** | blush white, pastel pink gradients, a blossom branch | pink gem with a blossom | ![[39-cherry-blossom-theme.png]] |
| **Night Blossom** | deep rose-black, pink accents, faint blossoms | pink gem | ![[38-night-blossom-theme.png]] |
| **Pure White** | white surfaces, pink accents | pink gem | ![[36-white-theme.png]] |
| **Crimson** | black, red and white | red gem with a star | ![[40-crimson-theme.png]] |

- **Accent colour:** "Theme colour" (default) uses each theme's own colour; or pick a preset/custom colour that applies on top of any theme.
- **Credit footer** "Made By Crumbs And 21kid" is 25 % transparent and uses the theme's gradient (purple→white, pink→white, red→white).
- **Effects:** animations and background glow can be turned off.
- The window background and caption buttons follow the theme.

## How it is built
All colours are tokens in `src/renderer/src/styles/tokens.css`; a theme is a block of overrides on `:root[data-theme='…']`, including `--rgb-*` triplets used for translucent colours (`rgba(var(--rgb-primary), 0.3)`). Adding a theme: tokens block + preview CSS + an entry in `THEMES` (SettingsPage) and `ThemeId` (settings.ts). See [[How the UI Works]] and ADR-009 in [[Architecture Decision Records]].

---

*Made by Crumbs + 21kid*
