---
tags: [architecture, structure]
---
# Application Structure

```
Underune/
├─ src/
│  ├─ shared/        types, IPC contract, settings, game definitions (used by main + UI)
│  ├─ main/          Electron main process (all real work)
│  │  ├─ index.ts    window, protocol, IPC routing, tray, start-up tasks
│  │  ├─ services.ts creates and connects every service
│  │  ├─ core/       logger, events, tasks, notifications, paths, fs helpers
│  │  ├─ db/         SQLite wrapper + migrations
│  │  ├─ settings/   settings service (sanitised JSON in SQLite)
│  │  ├─ steam/      VDF parser, Steam locator, library scanner, artwork
│  │  ├─ games/      GameMaker data.win reader, verifier, GameService
│  │  ├─ instances/  InstanceManager
│  │  ├─ launch/     Launcher, process helpers, Undertale save swap
│  │  ├─ mods/       archives, analyzer, VCDIFF, stores, applier, ModService
│  │  ├─ downloads/  DownloadManager
│  │  ├─ sources/    GameBanana, Game Jolt, Underune community, HTTP client
│  │  ├─ modpacks/   ModpackService
│  │  ├─ backups/    BackupService
│  │  ├─ community/  CommunityService, encrypted secret store
│  │  ├─ system/     image proxy, storage usage
│  │  └─ ipc/        handlers (one function per API method)
│  ├─ preload/       exposes window.underune (invoke + events)
│  └─ renderer/      React UI (index.html, pages/, components/, styles/, assets/)
├─ server/           self-hostable community server (Node, SQLite)
├─ tests/            unit/, integration/, e2e/, helpers/
├─ scripts/          icons, installer art, screenshots, server build
├─ build/            icon.ico/png, installer bitmaps, installer.nsh
├─ Documentation/Obsidian/   this vault
├─ electron-builder.yml      installer configuration
└─ release/          built installer (Underune-Setup-0.1.0.exe)
```

## User data (`%APPDATA%\Underune`)
`underune.db` · `instances/<id>/game` and `/saves` · `mods/` (content store) · `downloads/` · `backups/<instance>` · `cache/` · `artwork/` · `temp/` · `save-vault/` · `logs/`. Set `UNDERUNE_DATA_DIR` to use another folder (tests and portable use).

Related: [[Project File Guide]] · [[Backend Architecture]]

---

*Made by Crumbs + 21kid*
