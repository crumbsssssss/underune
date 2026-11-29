---
tags: [architecture]
---
# Architecture Overview

Underune is an **Electron** app with three parts plus an optional server:

```
┌──────────────────────────── Underune.exe ────────────────────────────┐
│  Renderer (React UI, sandboxed)                                      │
│     pages/ components/ store.ts ── window.underune.invoke(...) ──┐   │
│                                                                  │   │
│  Preload (contextBridge) ── one IPC channel "underune:invoke" ───┤   │
│                                                                  ▼   │
│  Main process (Node.js)                                              │
│     ipc/handlers.ts → services.ts (composition)                      │
│     steam/  games/  instances/  launch/  mods/  downloads/           │
│     sources/ (GameBanana, Game Jolt, Underune)  modpacks/  backups/  │
│     community/  settings/  db/ (node:sqlite)  core/ (logger, tasks)  │
└──────────────────────────────────────────────────────────────────────┘
        │ reads (never writes)                │ HTTPS
        ▼                                     ▼
  Steam folders & real games         gamebanana.com · gamejolt.com
                                     Underune community server (server/)
```

## Key ideas
- **The UI never touches the disk or network.** It calls typed methods (`games.scan`, `mods.prepareLocal`, …) defined once in `src/shared/ipc.ts`. Results come back as `{ ok, value }` or `{ ok: false, error }`. See [[Frontend Architecture]].
- **Services own the logic** in the main process; `services.ts` wires them together (dependency injection by hand, easy to test). See [[Backend Architecture]].
- **Events flow back** to the UI (`games.changed`, `task.progress`, `download.changed`, …) so the UI is a live cache. See [[How the UI Works]].
- **Everything persistent is in SQLite** (`underune.db`) plus files under the data folder. See [[Database Design]].
- **Safety first**: sandboxed renderer, Content-Security-Policy, path validation, no execution of mod content. See [[Security Architecture]].

## Where things live
See [[Application Structure]] for the folder tree and [[Project File Guide]] for a file-by-file tour.

## Technology
Electron 45 · React 19 · TypeScript 7 · Zustand · lucide-react · electron-vite/Vite · Vitest · Playwright · electron-builder (NSIS) · yauzl/yazl · 7z-wasm. Decisions: [[Architecture Decision Records]].

---

*Made by Crumbs + 21kid*
