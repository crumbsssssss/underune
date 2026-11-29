---
tags: [learning, setup]
---
# Getting Started

## Just want to use it?
Run `Underune-Setup-0.1.0.exe`. Windows SmartScreen will warn because the installer is not signed yet: *More info* → *Run anyway*. Choose "only for me" (no admin needed) and a folder. See [[User Guide]].

## Working on the code
**Requirements:** Windows 10/11, Node.js ≥ 22.13 (developed with 26.13), npm 11. Steam with Undertale/Deltarune is useful but not required for tests.

```
npm install            # installs dependencies (only esbuild's install script is allowed)
npm run dev            # starts the app with hot reload
npm run typecheck      # TypeScript check of app, server and tests
npm test               # unit + integration tests (Vitest)
npm run build          # production build into out/
npm run test:e2e       # end-to-end tests on the built app (Playwright)
npm run dist           # build + Windows installer into release/
npm run server:build && npm run server:start   # community server on :4870
```

### Dependencies (pinned)
Runtime: `7z-wasm` 1.2.0, `yauzl` 3.4.0, `yazl` 3.3.1. Build/UI: Electron 45.3.2, React 19.3, Zustand 5.1, lucide-react, electron-vite 6, Vite 8, TypeScript 7, Vitest 5, Playwright 1.65, electron-builder 26.18, esbuild 0.28, Inter/Outfit fonts. All versions were at least two weeks old when chosen.

### Tips
- `UNDERUNE_DATA_DIR=<folder>` runs the app with separate data (great for experiments).
- `UNDERUNE_STEAM_ROOT=<folder>` + `UNDERUNE_DISABLE_REGISTRY=1` point it at a fake Steam (that is what the tests do).
- Very deep folder paths (over 260 characters) break some Windows tools — NSIS could not build and fonts failed to load in this session's scratch folder. Keep the project in a short path such as `C:\dev\Underune`. ([[Bug Reports]] #14, #15)

Next: [[Project File Guide]] → [[How the UI Works]] → [[How to Add New Features]].

---

*Made by Crumbs + 21kid*
