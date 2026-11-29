---
tags: [architecture, frontend]
---
# Frontend Architecture

## Stack
React 19 + TypeScript, Zustand for state, lucide-react icons, plain CSS with design tokens (no CSS framework). Fonts: Inter and Outfit (bundled, no network).

## Talking to the main process
`src/renderer/src/api.ts` wraps `window.underune.invoke(method, ...args)`. The method names and their argument/return types come from `src/shared/ipc.ts`, so a typo or a wrong argument is a compile error. Failures arrive as structured errors (`code`, `message`, `hint`) and are shown as friendly toasts by `act()` in `store.ts`.

## State (`store.ts`)
The store is a **cache** of main-process data: filled at start-up, then kept current by events (`games.changed`, `instances.changed`, `task.progress`, `download.changed`, `community.changed`, …). Pages read from it with selectors such as `useApp((s) => s.games)`.
Lessons learned: selectors must return stable values (filter in `useMemo`), otherwise React re-renders forever ([[Bug Reports]] #6). Navigation increases `route.visit`, so clicking the current page reloads it.

## Layout
`App.tsx` renders the shell — `Sidebar` (navigation + live Activity list + profile), `TopBar` (title, search, notifications), the page, `CreditFooter` ("Made By Crumbs And 21kid", 75 % opacity gradient) and toasts. Dialogs render through a portal so transformed parents cannot trap them.

## Pages
Home · Games · Mods · Modpacks · My Mods · Instances · Downloads · Community · Publish · Creator Profiles · Settings · About — one file each in `pages/`.

## Styling and themes
`styles/tokens.css` defines every colour as a custom property; themes override tokens only. See [[Themes]] and [[How the UI Works]].

## Security
The renderer is sandboxed with context isolation, has no Node access, may not navigate or open windows, and runs under a strict Content-Security-Policy in production. Images from the internet go through the `underune-art://` proxy. See [[Security Architecture]].

---

*Made by Crumbs + 21kid*
