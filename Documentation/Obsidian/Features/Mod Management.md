---
tags: [feature, mods]
---
# Mod Management

![[07-mods-gamebanana.png]]

## Browsing (Mods page)
- Sources: **GameBanana** (official `apiv11`), **Game Jolt** (public site endpoints), **Underune Community** (your server), **From a file**.
- Search, category filter, sort (Most downloaded, Newest, Recently updated, Most liked, …), game switch, target instance picker.
- Details: description (HTML converted to text), images, files with size and checksum, credits, requirements, compatible versions.
- Only one request result is ever shown: a slow reply from a previous source can no longer overwrite the current list ([[Bug Reports]] #12).

## Installing (one click)
1. **Download** with resume and checksum check ([[Download Manager]]).
2. **Read the archive safely** (zip/7z/rar in memory) and reject anything dangerous.
3. **Plan**: match every file to the game folder (longest path match, chapter hints); xdelta patches find their target by checksum; executables, scripts and docs are skipped. Questions (which chapter? which variant?) are asked before anything changes.
4. **Back up** originals into the instance's originals store.
5. **Apply** in a staging folder, write the journal, then commit.
6. **Verify** the result. If anything fails, the instance is rolled back.

## My Mods
Per instance: enable/disable (really restores original files), load order (later wins), update checks, reinstall, uninstall, history, *Restore original files*, *Reset to vanilla*.

## Rules
Executables are never installed. A mod for another game version is flagged. Mods never touch the Steam installation.

Teaching note: [[How Mod Installation Works]] · Code: `src/main/mods/`

---

*Made by Crumbs + 21kid*
