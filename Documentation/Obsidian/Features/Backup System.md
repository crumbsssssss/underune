---
tags: [feature, backups]
---
# Backup System

Three layers protect your games and saves:

1. **Original files** — the first time a mod changes a game file in an instance, the original goes into that instance's originals store. Disabling or uninstalling a mod restores it exactly. Always on.
2. **Restore points** — snapshots of an instance's mod list, order and settings. Made automatically before installing a modpack or updating mods (Settings → Mods & backups) or by hand; restore with one click. Older ones are pruned (default: 20 kept).
3. **Journals** — every multi-step change (mod install, Undertale save swap) writes a journal first, so a crash is repaired at the next start.

Also: the database is backed up before each migration, and the Steam installation itself is never written to, so it is always a clean fallback.

Code: `src/main/backups/backupService.ts`, `src/main/mods/applier.ts`, `src/main/launch/saveSwap.ts`

---

*Made by Crumbs + 21kid*
