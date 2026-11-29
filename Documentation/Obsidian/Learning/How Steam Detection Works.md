---
tags: [learning, steam]
---
# How Steam Detection Works

Think of Steam as a librarian with several shelves (libraries) on different drives.

## 1. Find the librarian (`steamLocator.ts`)
Ask the Windows registry where Steam is (`reg.exe query HKCU\Software\Valve\Steam /v SteamPath`). Fall back to `HKLM` and common folders. Each candidate must *look like* Steam (`steamapps/libraryfolders.vdf`, `config/config.vdf` or `steam.exe`). The path is converted to its real casing with `realpath.native`.

## 2. List the shelves (`vdf.ts`, `libraryScanner.ts`)
`libraryfolders.vdf` is Valve's VDF text format:
```
"libraryfolders" { "0" { "path" "D:\\SteamLibrary" "apps" { "391540" "…" } } }
```
Underune's small parser turns it into objects. Old files (`"1" "D:\\Games"`) are supported too.

## 3. Read each game's card (`appmanifest_<appid>.acf`)
Gives `installdir`, `buildid` and `StateFlags` (bit 4 = fully installed). The game folder is `<library>/steamapps/common/<installdir>`.

## 4. Look inside the game (`gamemaker.ts`, `verifier.ts`)
`data.win` is a chunked file (`FORM` → `GEN8`, `STRG`, …). GEN8 holds the game name and window title; STRG holds all text — Underune finds the version string (`1.08`, `1.52`) there. Deltarune's `chapterN_windows` folders are found and each `data.win` checked.

## 5. Report
`GameService` stores the result, emits `games.changed`, and the UI updates. Missing or damaged games get a clear status and a fix button (Install via Steam, Verify, Change location).

Try it: Games → *Rescan Steam*. Tests: `tests/unit/steamDetection.test.ts` builds fake Steam folders in temp directories. Feature note: [[Steam Detection]].

---

*Made by Crumbs + 21kid*
