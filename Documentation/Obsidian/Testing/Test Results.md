---
tags: [testing, results]
---
# Test Results

Latest runs — 2026-11-28, Windows 11 Pro (26300), Node 26.13.1, Electron 45.3.2.

| Suite | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | **0 errors** |
| Unit + integration | `npm test` | **117 / 117 passed** (10 files) |
| E2E — dev build | `npm run test:e2e` | **9 passed, 1 skipped** (the packaged-only font test) |
| E2E — packaged app (`release/win-unpacked`) | `UNDERUNE_E2E_EXE=… npx playwright test` | **10 / 10 passed** |
| E2E — copy installed by `Underune-Setup-0.1.0.exe` | same, pointed at the installed exe | **10 / 10 passed** (previous build; the final build was verified via win-unpacked) |
| Installer | silent install / uninstall | install ✔, shortcuts ✔, Apps & Features ✔, uninstall ✔ (first build), updater cache removed ✔; scripted uninstall later blocked — [[Bug Reports]] #23 |

## History
| Date | Unit+integration | Notes |
|---|---|---|
| Phase 3 | 40/40 | after fixing bugs #1, #2 |
| Phase 4 | 60/60 | instances and launching |
| Mod system | 107/107 | archives, VCDIFF, installer |
| Community + modpacks | 116/116 | real server in-process |
| Themes | 117/117 | five themes, accent migration |

Screenshots of the real app for every page and theme: `Assets/screenshots/` (see [[Home]]).

---

*Made by Crumbs + 21kid*
