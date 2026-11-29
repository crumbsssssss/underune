---
tags: [release, changelog]
---
# Release Notes

## Underune 0.1.0 — 2026-11-28
First release. Installer: `Underune-Setup-0.1.0.exe` (Windows 10/11 x64, ~109 MB).

### Highlights
- Finds Undertale, Deltarune and the Deltarune Demo through Steam — every library, any drive, non-default Steam folders — and verifies the files and versions.
- Play **Vanilla** or **instances** with their own mods and separate saves.
- **Direct Deltarune chapter launch** for every chapter installed on your PC.
- Mods from **GameBanana**, **Game Jolt**, an **Underune community server** or a **local file** (zip, 7z, rar, xdelta), with search, categories and sorting.
- Safe installs: checksum-verified downloads, executable blocking, automatic backups of original files, enable/disable, load order, one-click restore.
- **Modpacks** (all-or-nothing installs, `.underunepack` import/export).
- **Community**: accounts, creator profiles, publishing with review, reports, announcements, genuine download counts.
- **Five themes**: Purple (default), Cherry Blossom, Night Blossom, Pure White, Crimson; optional custom accent.
- Live **Activity** list in the sidebar, desktop notifications, tray option.

### Known limitations
- The installer is **not code-signed**: Windows SmartScreen shows "Windows protected your PC" → *More info* → *Run anyway*.
- **Undertale instances need Steam running** (Steam checks ownership), and Undertale instances with separate saves run **one at a time** (save swap). Deltarune instances can run together.
- Game Jolt has no official mod API and provides **no checksums**; Underune shows this honestly and verifies archives after download.
- xdelta patches that use **secondary compression** need an external `xdelta3.exe` (Settings → Mods & backups).
- The **community** needs a server address; nothing is hosted for you yet.
- English only. Windows only was built and tested.
- In this development environment, the uninstaller could not be started from automated scripts on one machine ("Access is denied"); it worked when run normally. See [[Bug Reports]].

---

*Made by Crumbs + 21kid*
