---
tags: [testing, integration]
---
# Integration Tests

`tests/integration/` — real services, real SQLite and real files in temp folders.

| File | Covers |
|---|---|
| `gameService.test.ts` | full scans, status changes, "full game unlocked" notification, manual paths, settings persistence and repair, **theme/accent migration across all five themes** |
| `instancesAndLaunch.test.ts` | create/rename/duplicate/delete/default, locks, launch plans for every target, concurrency rules, Undertale save swap incl. crash recovery |
| `downloads.test.ts` | local HTTP server: progress, resume with Range, retries with back-off, checksum failure, re-use of verified files, persistence |
| `mods.test.ts` | overlay mods, variants, chapter questions, xdelta patches, load order, enable/disable restoring originals, uninstall, journal recovery, GameBanana-shaped downloads |
| `community.test.ts` | the real community server in-process: accounts and rules, publishing with uploads, moderation, permissions, genuine download counts, reports, modpacks |

Helpers: `tests/helpers/fixtures.ts` (fake Steam + games), `zip.ts` (zip/7z writers incl. malicious archives), `server.ts` (local HTTP), `context.ts` (service context), `electron-stub.ts`.

---

*Made by Crumbs + 21kid*
