---
tags: [testing, bugs]
---
# Bug Reports

Every real bug found during development, its cause and its fix. "Env" = caused by the development environment, not Underune.

| # | Bug | Cause | Fix | Status |
|---|---|---|---|---|
| 1 | Test found the real `C:\Program Files (x86)\Steam` | a leftover empty `steamapps` folder was accepted as Steam | require `libraryfolders.vdf`/`config.vdf`/`steam.exe`; sandboxed locator in tests; regression test | fixed |
| 2 | No "full game unlocked" notification | "first scan" inferred per game | check whether any scan happened before | fixed |
| 3 | New instance returned as *busy* | lock released after building the result | release before | fixed |
| 4 | Crash at start: `requireSingleInstanceLock` | wrong API name, typecheck not run | `requestSingleInstanceLock`; typecheck before every build | fixed |
| 5 | Chapter dialog inside a hovered card | `transform` on a parent traps `position: fixed` | dialogs render through a portal | fixed |
| 6 | React error #185 (infinite loop) | selector returned a new array each time | stable selectors + `useMemo` | fixed |
| 7 | Paths shown in lower case | Steam's registry value is lower case | `realpath.native` | fixed |
| 8 | Missing "replaces data.win" warning | ambiguous destinations not checked | also check candidate destinations | fixed |
| 9 | Download retries without waiting | queue restarted the item in `finally` | per-item "not before" time | fixed |
| 10 | White theme: Launch button and selects invisible | `:root[data-theme='white'] .btn` (0,3,0) beat `.btn.primary` | light-theme rules wrapped in `:where()` (zero specificity) | fixed |
| 11 | "â€™" and "â€"" in server text | PowerShell 5.1 read UTF-8 as ANSI and wrote it back | fixed strings; only edit with UTF-8-safe tools | fixed |
| 12 | Mods → Community tab showed GameBanana mods | a slower previous request overwrote the list | request numbering, clear on source change, wait for a valid sort | fixed |
| 13 | Home "No announcements yet" though one existed | panel loaded once; same-page navigation did not reload | reload on server/account change; `route.visit` reloads the page | fixed |
| 14 | Fonts not loading in dev/test runs | font paths exceeded 260 characters (deep scratch folder) | none needed in the app; packaged app verified (E2E #9) | env |
| 15 | NSIS could not open its include files | same 260-character limit | build through a short path (junction + preserve-symlinks) | env |
| 16 | Screenshots showed the wrong page | real mouse clicks landed in the visible test window | test windows ignore real mouse input | fixed |
| 17 | Crashed screenshot run left data behind | no cleanup on failure | `try/finally`, refuse a non-empty data folder | fixed |
| 18 | First admin shown as "verified" | server auto-verified the first account | nobody starts verified | fixed |
| 19 | Deprecation warnings for safeStorage | sync API deprecated in Electron 45 | async `encryptStringAsync`/`decryptStringAsync`, in-memory cache | fixed |
| 20 | Dark-on-dark text on game artwork in light themes | `.muted` used the light theme's dark grey | light text on artwork in every theme | fixed |
| 21 | Night Blossom: white blur behind a stat | `backdrop-filter` blurred a blossom into a blob | no blur, more opaque cards | fixed |
| 22 | 114 MB copy of the installer left in `%LOCALAPPDATA%\underune-updater` | electron-builder keeps it for electron-updater (unused) | `build/installer.nsh` removes it on install and uninstall | fixed |
| 23 | Uninstaller "Access is denied" when started from scripts | unknown Windows policy on this PC (not UAC, not Smart App Control); it ran fine once | leftovers removed by hand; needs a manual check | open |
| 24 | Server route clash (`/reports/:id/resolve`) | first match won | most specific route wins | fixed |
| 25 | Server failed on first start | data folder not created | `mkdirSync` | fixed |
| 26 | Community lists stale after publishing | 30-second response cache | cache removed | fixed |

---

*Made by Crumbs + 21kid*
