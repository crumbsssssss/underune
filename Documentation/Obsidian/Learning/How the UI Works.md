---
tags: [learning, ui]
---
# How the UI Works

## The loop
1. `main.tsx` loads fonts and CSS, renders `<App/>`.
2. `bootstrap()` in `store.ts` fetches settings, games, instances, downloads… and subscribes to events.
3. Pages read from the store; actions call `api('method', …)` through `act()`, which shows a success or error toast.
4. The main process emits events; the store updates; React re-renders.

## Navigation
`navigate(page, params)` sets `route` (with a `visit` counter, so the page reloads even if it is the same) and keeps a short history for the back arrow.

## Styling
- **Tokens** (`tokens.css`): colours, gradients, radii, shadows, fonts. Components only use tokens: `background: var(--c-card)`, `rgba(var(--rgb-primary), 0.3)`.
- **Themes** set `data-theme` on `<html>`; each theme overrides tokens. Light-theme-only tweaks use `:where(:root[data-theme='blossom'], :root[data-theme='white'])` — `:where()` has zero specificity, so it never beats a more specific rule by accident (that bug made white buttons invisible once — [[Bug Reports]] #10).
- Things on **game artwork** (cards, heroes) always use light text and a dark scrim (`--rgb-scrim`), whatever the theme.

## Async data in components
When a request depends on changing inputs (search, source, sort), ignore replies to outdated requests — keep a counter in a `useRef` or a `current` flag in the effect. See `ModsPage.tsx` ([[Bug Reports]] #12).

## Accessibility
Buttons have labels (`aria-label` for icon buttons), toggles are `role="switch"`, focus is visible, text contrast was checked in every theme.

Related: [[Frontend Architecture]] · [[Themes]]

---

*Made by Crumbs + 21kid*
