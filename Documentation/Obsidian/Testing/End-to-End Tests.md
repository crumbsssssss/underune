---
tags: [testing, e2e]
---
# End-to-End Tests

`tests/e2e/app.spec.ts` with Playwright's Electron support. Each run creates a fake Steam library (Undertale 1.08, Deltarune 1.52 with chapters 1–4, no demo) in a temp folder and starts the real app against it. The test window ignores real mouse input, so someone using the PC cannot disturb it ([[Bug Reports]] #16).

| # | Test |
|---|---|
| 1 | detects both games from the Steam library with their real versions |
| 2 | every page in the sidebar opens without errors |
| 3 | creates, renames, duplicates and deletes an instance through the UI |
| 4 | the chapter selector shows exactly the chapters of the installed game |
| 5 | installs zip and 7z mods into an instance, and the UI toggle really restores the original file |
| 6 | the Deltarune Demo is shown as not installed, with the official way to get it |
| 7 | a rescan finds the library again |
| 8 | all five themes apply, and Purple is the default |
| 9 | the packaged app loads its own fonts (packaged runs only) |
| 10 | settings and instances survive a restart |

Runs:
```
npm run build && npm run test:e2e                                   # dev build
set UNDERUNE_E2E_EXE=release/win-unpacked/Underune.exe && npx playwright test   # packaged
```
The same suite also ran against a copy **installed by the real setup.exe**. Results: [[Test Results]].

---

*Made by Crumbs + 21kid*
