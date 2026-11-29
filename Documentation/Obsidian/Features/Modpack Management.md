---
tags: [feature, modpacks]
---
# Modpack Management

![[30-modpacks.png]]

- **What a modpack is:** a manifest (`underune-modpack.json`, format 1) listing mods by reference — `gamebanana`, `gamejolt`, `underune` (community) or `embedded` (a file inside the pack, identified by SHA-256) — plus game, chapter and version.
- **Install** into a **new instance** (deleted again if anything fails) or an **existing** one (a restore point is made first). Every mod is downloaded, verified and installed in order: **all or nothing**.
- **Update / remove** an installed pack from the Modpacks page.
- **Export** an instance as a `.underunepack` (zip with manifest and embedded files) and **import** one.
- **Community packs** can only reference published mods, never embed files — so nobody redistributes other people's work.

Code: `src/main/modpacks/modpackService.ts` · Related: [[Mod Management]] · [[Backup System]]

---

*Made by Crumbs + 21kid*
