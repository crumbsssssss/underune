---
tags: [feature, steam]
---
# Steam Detection

**What the user sees:** both games appear on Home with their version (Undertale 1.08, Deltarune 1.52), Steam build and status. Games → *Rescan Steam* repeats the scan; Settings → Games shows every location, with *Change…* and *Verify*.

## What it does
1. Finds the Steam client: registry (`HKCU\Software\Valve\Steam\SteamPath`, then `HKLM … InstallPath`), then default folders. A folder only counts if it really is Steam (has `libraryfolders.vdf`, `config.vdf` or `steam.exe`) — a leftover empty `steamapps` folder on the test machine taught us that ([[Bug Reports]] #1).
2. Reads **every library** from `libraryfolders.vdf` (new and old formats), on any drive.
3. Reads `appmanifest_<appid>.acf` for Undertale (391540), Deltarune (1671210) and the Deltarune Demo (1690940): install folder, build id, whether the download is complete.
4. **Verifies** the folder: executable present, `data.win` readable, GameMaker header matches the game, chapters found (Deltarune).
5. Reads the **version** from the game's own data (`STRG` strings), never guessed.
6. Statuses: Installed · Not installed · Damaged · Updating/incomplete · Selected manually.
7. Artwork comes from your own Steam cache (`appcache/librarycache`) — never downloaded or bundled.

## Manual locations
Settings → Games → *Change…* picks a folder; it is verified the same way and remembered.

## Deltarune Demo
Detected separately. If the full game is missing, Home can show the demo (clearly labelled). When the full game appears later, a notification says it was unlocked.

Teaching note: [[How Steam Detection Works]] · Code: `src/main/steam/`, `src/main/games/` · Tests: [[Unit Tests]], [[Integration Tests]]

---

*Made by Crumbs + 21kid*
