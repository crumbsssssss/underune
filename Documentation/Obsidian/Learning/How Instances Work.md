---
tags: [learning, instances]
---
# How Instances Work

An instance is a folder: `instances/<id>/game` (a copy of the game) and `instances/<id>/saves` (its own saves, if separate). Its row in the `instances` table holds the name, game, save mode, chosen chapter and flags.

## Creating
1. Validate the name (unique per game) and that the game is installed and verified.
2. Copy the game folder (progress shown in Activity).
3. Undertale: write `steam_appid.txt`.
4. Mark not-busy, emit `instances.changed`.

## Locks
`withLock(id, fn)` makes sure only one change happens to an instance at a time (installing a mod while duplicating would be dangerous). The UI shows *Busy*.

## Saves
- *Separate*: Deltarune via `LOCALAPPDATA` redirect; Undertale via save swap ([[Undertale Integration]]).
- *Shared*: the instance uses your normal saves (the UI warns that mods may affect them).

## Deleting
Removes the instance folder, its backups and separate saves after a confirmation that says exactly that. The Steam installation and other instances are not touched.

Feature note: [[Instance Management]] · Tests: `tests/integration/instancesAndLaunch.test.ts`, E2E "creates, renames, duplicates and deletes an instance through the UI".

---

*Made by Crumbs + 21kid*
