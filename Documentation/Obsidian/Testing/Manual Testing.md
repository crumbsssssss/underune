---
tags: [testing, manual]
---
# Manual Testing

## Done on the real machine (2026-11-28)
- **Steam detection** of the real install in a non-default folder (`C:\Program Files (x86)\Steam\Steam2`), one library, Undertale + Deltarune; demo absent. ✔
- **Real-game experiments** (with saves backed up and verified by SHA-256 before/after, 0 differences): copied Undertale needs `steam_appid.txt`; Deltarune chapter launch with `-game data.win launcher` (window title + no music errors); `LOCALAPPDATA` redirect works for Deltarune, not for Undertale. ✔ ([[Development Journal]])
- **Instances of the real games** created by the screenshot scripts in a throw-away data folder (Undertale 155 MB, Deltarune 849 MB copies). ✔
- **Live GameBanana and Game Jolt browsing**, details, sorting (metadata and thumbnails only; no third-party mod was downloaded). ✔
- A **test mod made from the user's own files** (Ruins music as menu music) installed into a temporary instance. ✔
- **Local community server**: register, publish, moderate, browse, install. ✔
- **Installer**: silent install to a scratch folder → files, shortcuts, Apps & Features entry ✔; E2E suite on the installed copy ✔; uninstall removed app, shortcuts and entry (first build) ✔; updater cache no longer left behind ✔. Starting the uninstaller from automation later failed with "Access is denied" (#23) — leftovers of the test install were removed by hand.

## Not done (needs a person at the PC)
- Pressing **Launch** in the app on the real games (instances and Deltarune chapters) — the underlying commands were verified by hand, but a full click-through launch of the real games from the finished app was not performed, to avoid opening games on the user's screen.
- Running the setup.exe interactively (the wizard pages) and uninstalling through Windows Settings.
- Installing a real third-party GameBanana mod (needs the user's permission per download).

## Checklist for a release
1. Install with the wizard; check SmartScreen text, shortcuts, the Purple theme on first start.
2. Launch Undertale vanilla and an instance (Steam running); launch Deltarune chapter 2.
3. Install a GameBanana mod into an instance, disable it, uninstall it.
4. Switch through all five themes.
5. Uninstall from Windows Settings; confirm `%APPDATA%\Underune` is kept.

---

*Made by Crumbs + 21kid*
