---
tags: [journal, changelog]
---
# Development Journal

A chronological record of how Underune was built: what was inspected, what was decided, what broke and how it was fixed. Newest entries are at the bottom of each day.

Related: [[Architecture Decision Records]] · [[Test Results]] · [[Bug Reports]] · [[Home]]

---

## 2026-11-28 — Phase 1: Inspection

### What was inspected
- **Project folder:** empty — Underune was started from scratch (no existing code or configuration to preserve).
- **Toolchains on the machine:** Node.js 26.13.1, npm 11.20.0, Python 3.13 and .NET are installed. **git and Rust are not installed**, so the project is not a git repository and a Rust-based framework (Tauri) was not an option without installing more software.
- **Obsidian:** version 1.15.1 is installed (`C:\Program Files\Obsidian`). The vault is written as plain Markdown so it opens directly in Obsidian.
- **Steam:** found through the Windows registry at `C:\Program Files (x86)\Steam\Steam2` — a **non-default** location, which proved the scanner must never hardcode `C:\Program Files (x86)\Steam`.
- **Steam library list:** `steamapps/libraryfolders.vdf` lists one library containing app `391540` (Undertale) and `1671210` (Deltarune).
- **App manifests:** `appmanifest_391540.acf` → `installdir "Undertale"`, build `4279148`; `appmanifest_1671210.acf` → `installdir "DELTARUNE"`, build `24484059`.

### What the game folders contain
| Game | Key files | Size |
|---|---|---|
| Undertale | `UNDERTALE.exe`, `data.win` (60 MB), `steam_api.dll`, ~200 `mus_*.ogg` music files | 155.5 MB, 219 files |
| Deltarune | `DELTARUNE.exe`, root `data.win` (chapter select), `chapter1_windows` … `chapter5_windows` each with its own `data.win`, shared `mus/` folder | 848.6 MB, 485 files |

**Important:** the installed Deltarune has **five** chapters. This confirmed that chapters must be *detected from disk*, never hardcoded.

### Reading the games' own data (GameMaker `data.win`)
`data.win` is a GameMaker "IFF" file: `FORM` header followed by chunks such as `GEN8` (general info) and `STRG` (all strings). A small Python script read:
- **GEN8 display names:** each chapter's data declares a window title — `DELTARUNE Chapter 1` … `DELTARUNE Chapter 5`. Underune uses this to *prove* which chapter is running.
- **Build timestamps:** Undertale data built 2017-11-17; Deltarune chapters built 2026-03 to 2026-07.
- **Version strings in STRG:** Undertale contains `1.08`; Deltarune chapters contain `1.52` (the in-game footer reads "DELTARUNE 1.52 (C) Toby Fox 2018-2026").
- **Chapter titles:** the chapter-select data contains exactly four titles — "The Beginning", "A Cyber's World", "Late Night", "Prophecy". There is **no title for chapter 5**, so Underune shows "Chapter 5" without inventing a name.

### Research on mod sources
- **GameBanana** has a public JSON API (`/apiv11`). Undertale = game `5506`, Deltarune = game `6755`. Mod listings include genuine like/view counts; mod profiles include **genuine per-file download counts, file sizes, MD5 checksums and GameBanana's own virus-scan result**. Working sort keys were found by testing: `Generic_Newest`, `Generic_LatestUpdated`, `Generic_MostLiked`, `Generic_MostViewed`, `Generic_MostDownloaded`, `Generic_MostCommented`, `Generic_LatestModified`, `Generic_Oldest` (sorting by name returns HTTP 400, so Underune sorts names locally).
- **Game Jolt** has no official browsing API, but its public website endpoints (`/site-api/web/search/games`, `/site-api/web/discover/games/overview/<id>`) return packages, builds, file names, sizes and genuine download counts — but **no checksums**. Most results are standalone fan games, not mods.
- **Deltarune Demo** = Steam app `1690940` (not installed on this machine — useful for testing the "not installed" path).

---

## 2026-11-28 — Real-game experiments (before designing instances)

All experiments ran with the real save folders backed up first (32 files, SHA-256 recorded) and were verified afterwards: **0 differences**.

### Experiment 1 — can a copied Undertale folder run? → **No, not as-is**
Launching `UNDERTALE.exe` from a copied folder printed:
```
Steam - SteamAPI_RestartAppIfNecessary
Steam - Restart required
Steam restarting via client
```
and Steam started the **original** install instead. A naive "instance" would have silently run vanilla Undertale.

### Experiment 2 — the documented Steamworks fix → **Works**
With a `steam_appid.txt` file (content `391540`) in the copied folder, the instance ran *from its own folder*:
```
Steam - SteamApps()->BIsSubscribed()
LoadSteamLib and _steamInit both ok
```
Steam still checks ownership (`BIsSubscribed`). Underune therefore writes `steam_appid.txt` into every Undertale instance and requires Steam to be running.

### Experiment 3 — Deltarune direct chapter launch
- `DELTARUNE.exe -game data.win` from inside `chapter2_windows` opened **"DELTARUNE Chapter 2"** (window title) — but logged `could not find file 'mus/menu.ogg'`.
- Disassembling the string constants of the chapter's `snd_init` and `scr_init_launch_parameters` functions showed: music is loaded from `mus/` normally, or from `working_directory + "../mus/"` when the global `launcher` flag is set — and that flag is set when the command line contains the word **`launcher`**, which the chapter select adds through `get_chapter_switch_parameters()`.
- `DELTARUNE.exe -game data.win launcher` from inside `chapter2_windows`: window **"DELTARUNE Chapter 2"**, **0 music errors**. This exactly reproduces the game's own `game_change("/chapter2_windows", "-game data.win launcher")`.

### Experiment 4 — can saves be separated per instance?
- **Deltarune:** with `LOCALAPPDATA` pointed at a test folder holding a *copy* of the saves, chapter 2 read the copied `config` (it switched to fullscreen as configured) — the redirect works. Deltarune instances can have fully separate saves and run at the same time.
- **Undertale:** with both `LOCALAPPDATA` and `USERPROFILE` redirected, no save folder appeared in the test location (the GameMaker 1.4 runner resolves the folder through Windows APIs). Undertale instances therefore use a **crash-safe save swap** instead (see [[Instance Management]]).
- Undertale has no Steam Cloud folder (`steam_autocloud.vdf` exists only for Deltarune), so swapping Undertale saves cannot upset Steam Cloud.

> A screenshot taken during one probe accidentally captured the desktop (the game had gone fullscreen). It was deleted immediately and not used.

---

## 2026-11-28 — Phase 2/3: Architecture and core

- Stack chosen: **Electron 45 + React 19 + TypeScript**, built with electron-vite; persistence with Node's built-in **`node:sqlite`** (verified to work inside Electron 45: Node 24.22.2, SQLite 3.53.4). See [[Architecture Decision Records]].
- Dependencies are pinned to versions that are **at least two weeks old** (supply-chain safety). npm 11 blocks install scripts by default; only `esbuild`'s was approved. Electron 45 downloads its runtime with its own `install.js` (checked against bundled checksums).
- Implemented: shared types and IPC contract, settings with sanitising, structured errors, logger with secret redaction, SQLite wrapper with migrations/backups/corruption recovery, VDF parser, Steam locator, library scanner, artwork lookup, GameMaker reader, installation verifier, GameService.

### Bugs found by the first test run (40 tests)
1. **Test leaked onto the real disk.** The "Steam missing" test still found `C:\Program Files (x86)\Steam`. Investigation showed that folder is a leftover (only `Steam2\` and an empty `steamapps\common`). **Real bug in the locator:** a bare `steamapps` folder was accepted as a Steam root. Fixed by requiring `libraryfolders.vdf`, `config.vdf`, `steam.exe` or `steam.sh`. Added a regression test that reproduces this exact layout, and sandboxed the test locator to temporary folders.
2. **Missing "full game unlocked" notification.** "First scan" was inferred from the game's own row; a game that was absent on the first scan never got the notification when it appeared later. Fixed by checking whether *any* scan had happened before.

Result after fixes: **40/40 passing**.

---

## 2026-11-28 — Phase 4: Instances, launching, save isolation

- Implemented `InstanceManager` (create/rename/duplicate/delete/default/verify), `Launcher` (vanilla, instances, chapters, Steam launches, stop, history), `SaveSwap` (journaled Undertale save swap) and process helpers.
- **Bug found:** `create()` returned the new instance while it was still marked *busy*. Fixed by releasing the lock before building the result.
- Result: **60/60 tests passing** (Steam detection, verification, instances, launch plans, concurrency, save-swap crash recovery).

---

## 2026-11-28 — App shell and first screenshots

- Built the Electron entry (secure window: sandbox, context isolation, no navigation/pop-ups), typed IPC routing, the `underune-art://` image protocol, the React shell (sidebar with live Activity list, top bar, toasts, credit footer "Made By Crumbs And 21kid"), Home, Games and Instances.
- **Bugs found while capturing screenshots:**
  1. `app.requireSingleInstanceLock` does not exist — the API is `requestSingleInstanceLock`. Caught only at runtime because type-checking had not been run yet → `npm run typecheck` is now run before every build.
  2. React error #185 (infinite render loop): a Zustand selector returned a freshly filtered array on every call. Fixed by selecting stable arrays and filtering in `useMemo`.
  3. The chapter selector rendered *inside* the hovered game card: a parent with `transform` traps `position: fixed`. Fixed by rendering all dialogs through a React portal.
  4. Paths showed in lower case because Steam's registry value is lower case. Fixed with `realpath.native` (true file-system casing).

## 2026-11-28 — Mod system

- **Archive safety** (`mods/archive.ts`): ZIP via yauzl with our own name decoding/validation; 7z/RAR via 7-Zip compiled to WebAssembly on an in-memory file system. Rejects traversal, absolute paths, device names, symlinks, duplicates, password protection, zip bombs.
- **VCDIFF/xdelta** (`mods/vcdiff.ts`): decoder (RFC 3284 + xdelta3's per-window Adler-32 and its "encoding length includes the checksum" rule) and an encoder for creators. A hand-built patch test covers RUN, overlapping COPY and the here/same/near address modes.
- **Install planner, stores and applier**: files are mapped by matching the real game folder; patches find their target by checksum; installs are computed in a staging folder and committed under a journal (`txn.json`).
- **Download manager** with Range resume, retries with back-off, MD5/SHA-256 verification.
- **Sources**: GameBanana (`apiv11`) and Game Jolt (public web endpoints). Remote HTML is converted to text; remote images go through a cached, allow-listed proxy.
- **Bugs found by the tests:**
  1. Retry back-off was skipped: the queue restarted the item immediately in `finally`. Fixed with a per-item "not before" time.
  2. The "replaces a whole data.win" warning was missing when the destination was still a question. Fixed by also checking candidate destinations.
  3. (Test design) A "corrupted download" test reused the same checksum as an earlier good file, and the manager correctly *re-used* the verified file instead of downloading.
- Result: **107/107 tests passing**.

## 2026-11-28 — New logo and live-data screenshots

- Redesigned the logo (faceted gem, carved "U", guiding star) as one SVG used by the UI and by `scripts/make-icons.cjs`, which renders `build/icon.png` and a multi-size `build/icon.ico` with Electron.
- Screenshots of the Mods page were taken with **live GameBanana and Game Jolt data** (metadata and thumbnails only). A small test mod was built locally from the user's own game files (Ruins music copied over the menu music) and installed into a temporary instance — no third-party mod was downloaded.

## 2026-11-28 — Community server, publishing and modpacks

- Wrote the self-hostable **community server** (`server/`): accounts (scrypt), hashed session tokens, rate limits, uploads validated with the same rules as installs, moderation queue, reports, announcements, activity feed, genuine download counting. Bundled with esbuild.
- App side: CommunityService with an **encrypted token store** (Windows DPAPI via safeStorage), Publish wizard, Create patch (xdelta encoder), My listings, Moderation tab, Creator Profiles.
- **Modpacks**: manifest format 1, all-or-nothing install into a new or existing instance, `.underunepack` import/export.
- Bugs: route clash on the server (#24), data folder not created (#25), stale community lists from a cache (#26), and **mojibake** after editing files through PowerShell 5.1 (#11) — since then files are only edited with UTF-8-safe tools.
- Result: **116/116**.

## 2026-11-28 — Polish, honesty fixes and screenshots

- White theme: buttons and selects on game cards were invisible — a CSS specificity bug (#10). All light-theme rules now use `:where()`.
- Screenshots kept showing the wrong page: real mouse clicks were landing in the visible test window (#16). Test windows now ignore real mouse input.
- Home's Announcements panel stayed empty after connecting (#13); clicking the current page now reloads it.
- The first server account was automatically "verified" (#18) — removed: verification is always a moderator decision.
- Switched to Electron's **async safeStorage** API (#19).
- Fonts failed to load only in this session's very deep scratch folder (#14, Windows 260-character limit); the packaged app was checked to load them.

## 2026-11-28 — Windows installer

- `electron-builder.yml`: NSIS assisted installer, per-user by default, choose folder, desktop + Start-menu shortcuts, uninstaller, user data kept on uninstall. Branded sidebar/header bitmaps rendered by `scripts/make-installer-art.cjs`.
- NSIS could not open its own include files from the deep folder (#15) → built through a short junction path with Node's `--preserve-symlinks`.
- Found that electron-builder leaves a 114 MB copy of the installer in `%LOCALAPPDATA%\underune-updater` (#22) → `build/installer.nsh` removes it.
- Verified: silent install, shortcuts, Apps & Features entry, **E2E suite on the installed copy (10/10)**, uninstall. Later scripted uninstalls were refused by Windows with "Access is denied" (#23, open); the test install's leftovers were removed by hand.

## 2026-11-28 — End-to-end tests

- Playwright suite (`tests/e2e/`): fake Steam in temp folders, every page, instance lifecycle through the UI, chapters, zip + 7z mods with the UI toggle checked on disk, demo state, rescan, themes, persistence after restart, packaged-app fonts.
- Runs against the dev build, the packaged `win-unpacked` app and an installed copy.

## 2026-11-28 — Themes: Cherry Blossom, back to Purple, Crimson

- The user asked for a **cherry blossom pink-and-white** look. All colours became design tokens; a pink logo with a blossom, a hand-drawn blossom branch in the background, pink installer art. Found on the way: a mods-list race (#12), low-contrast text on artwork (#20) and a blur artefact (#21).
- Then the user asked to **bring Purple back as the default**, keep Cherry Blossom as an extra, and add a **red/black/white** theme. Result: five themes — Purple (default), Cherry Blossom, Night Blossom, Pure White, Crimson — with per-theme logos (purple star, pink blossom, red star) and an optional accent colour ("Theme colour" by default). Settings from earlier builds are upgraded once (palette version 3). See [[Themes]] and ADR-009.
- Final checks: typecheck clean, **117/117**, E2E **9 + 1 skipped** (dev) and **10/10** (packaged).

---

*Made by Crumbs + 21kid*
