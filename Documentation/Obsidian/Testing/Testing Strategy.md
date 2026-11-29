---
tags: [testing]
---
# Testing Strategy

## Layers
| Layer | Tool | Where | What |
|---|---|---|---|
| Unit | Vitest | `tests/unit/` | parsers and pure logic: VDF, Steam detection, GameMaker reader/verifier, archive safety, VCDIFF — [[Unit Tests]] |
| Integration | Vitest | `tests/integration/` | real services with real SQLite, real files in temp folders, local HTTP servers, the real community server in-process — [[Integration Tests]] |
| End-to-end | Playwright (Electron) | `tests/e2e/` | the real app (dev build **and** packaged exe) driven like a user — [[End-to-End Tests]] |
| Manual / real machine | people + scripts | — | real Steam, real games, installer — [[Manual Testing]] |

## Ground rules
- **Never touch the real games or saves in automated tests.** Fixtures build fake Steam folders and structurally valid fake `data.win` files in temp directories (`tests/helpers/fixtures.ts`). The Steam locator is sandboxed (`UNDERUNE_STEAM_ROOT`, `UNDERUNE_DISABLE_REGISTRY=1`).
- **No mocks where the real thing is cheap**: real SQLite, real zip/7z archives, real HTTP over localhost, the real server code.
- **Test the bytes on disk**, not just return values (e.g. disabling a mod must restore the original file).
- **A test that fails because of a bug gets a regression test** that reproduces it. See [[Bug Reports]].
- Results are only reported after actually running. See [[Test Results]].

## Commands
`npm run typecheck` · `npm test` · `npm run build && npm run test:e2e` · packaged: set `UNDERUNE_E2E_EXE=release/win-unpacked/Underune.exe`.

---

*Made by Crumbs + 21kid*
