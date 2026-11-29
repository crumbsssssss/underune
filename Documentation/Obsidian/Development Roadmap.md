---
tags: [roadmap]
---
# Development Roadmap

## Done (0.1.0)
- [x] Inspection of the real machine and games; experiments on launching and saves ([[Development Journal]])
- [x] Electron + React + TypeScript app, typed IPC, SQLite with migrations ([[Architecture Overview]])
- [x] Steam detection across all libraries, verification, version detection, manual locations ([[Steam Detection]])
- [x] Vanilla and instance launching, Steam launches, running-process tracking ([[Game Launching]])
- [x] Instances with separate saves (Deltarune by redirect, Undertale by save swap) ([[Instance Management]])
- [x] Direct Deltarune chapter launching, verified by window title ([[Chapter Selection]])
- [x] Deltarune Demo support, kept separate from the full game ([[Deltarune Integration]])
- [x] Mods: GameBanana, Game Jolt, community, local files; zip/7z/rar; xdelta patches; load order; rollback ([[Mod Management]])
- [x] Download manager with resume and checksums ([[Download Manager]])
- [x] Modpacks: community packs, `.underunepack` import/export ([[Modpack Management]])
- [x] Community server, accounts, profiles, publishing, moderation, reports, announcements ([[Community Platform]])
- [x] Backups and restore points ([[Backup System]])
- [x] Five themes, credit footer, new logo ([[Themes]])
- [x] Windows installer (NSIS) with shortcuts and uninstaller
- [x] Unit, integration and end-to-end tests, including against the packaged app ([[Test Results]])

## Next
- [ ] **Code signing** for the installer, so Windows SmartScreen stops warning.
- [ ] Auto-update (electron-updater) once releases are hosted somewhere.
- [ ] Translations (the UI is English only today).
- [ ] macOS/Linux builds (the code is portable, but only Windows was built and tested).
- [ ] A hosted community server (today you run your own — see [[Community Platform]]).
- [ ] Separate Undertale saves for several instances *at the same time* (currently one at a time, see [[Undertale Integration]]).
- [ ] GameBanana file-level checksum display in the details page for every file.

See also [[Release Notes]] → *Known limitations*.

---

*Made by Crumbs + 21kid*
