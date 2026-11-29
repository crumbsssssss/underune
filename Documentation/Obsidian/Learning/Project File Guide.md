---
tags: [learning, files]
---
# Project File Guide

A tour of the files you will touch most. Folder overview: [[Application Structure]].

## Shared (`src/shared/`)
- `games.ts` — the three games (app ids, executables, GameBanana ids, save strategy) and the chapter launch arguments.
- `ipc.ts` — **the API**: every method the UI can call and every event it can receive.
- `settings.ts` — settings shape, defaults, sanitiser, theme ids, palette migration.
- `types.ts`, `errors.ts`, `format.ts`, `fileRules.ts` (which files mods may contain).

## Main process (`src/main/`)
- `index.ts` — window, `underune-art://` protocol, IPC router, tray, start-up recovery.
- `services.ts` — creates every service.
- `ipc/handlers.ts` — one small function per API method; calls services.
- `steam/vdf.ts`, `steamLocator.ts`, `libraryScanner.ts`, `artwork.ts` — [[How Steam Detection Works]].
- `games/gamemaker.ts` (reads `data.win`), `verifier.ts`, `gameService.ts`.
- `instances/instanceManager.ts` — [[How Instances Work]].
- `launch/launcher.ts`, `processes.ts`, `saveSwap.ts` — [[How Game Launching Works]].
- `mods/archive.ts` (safe archives), `analyzer.ts` (install plan), `vcdiff.ts` (xdelta), `storage.ts` (mod store + originals), `applier.ts` (staging + journal), `modService.ts`, `publishValidation.ts` — [[How Mod Installation Works]].
- `downloads/downloadManager.ts`, `sources/*`, `modpacks/`, `backups/`, `community/`, `db/`, `settings/`, `system/`, `core/`.

## UI (`src/renderer/src/`)
- `App.tsx` (shell, theme), `store.ts` (state), `api.ts` (bridge).
- `components/` — `ui.tsx` (Button, Modal, Badge, Toggle, Logo…), `Sidebar.tsx`, `Chrome.tsx` (top bar, toasts, footer), `GameControls.tsx` (launch, chapters), `InstallFlow.tsx`, `HomePanels.tsx`.
- `pages/` — one file per page.
- `styles/` — `tokens.css` (themes), `base.css`, `layout.css`, `components.css`, `pages.css`.
- `assets/` — `logo.svg` (purple), `logo-blossom.svg`, `logo-crimson.svg`, `blossoms.svg`.

## Elsewhere
- `server/src/` — community server (`app.ts` routes, `auth.ts`, `db.ts`, `router.ts`).
- `tests/` — see [[Testing Strategy]].
- `scripts/make-icons.cjs`, `make-installer-art.cjs`, `screenshots.mjs`, `build-server.mjs`.
- `electron-builder.yml`, `build/installer.nsh` — the installer.

---

*Made by Crumbs + 21kid*
