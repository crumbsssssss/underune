---
tags: [learning, mods]
---
# How Mod Installation Works

Installing is two steps so the user can decide before anything changes: **prepare** then **confirm**.

## Prepare (`modService.prepareRemote` / `prepareFromFile`)
1. **Get the file** — download it (verified) or take the local file.
2. **Open it safely** (`archive.ts`) — zip via yauzl with our own name checks; 7z/rar via 7-Zip compiled to WebAssembly, in memory. Bad names, links, encryption, bombs → refused.
3. **Analyse** (`analyzer.ts`) — for each entry find where it belongs in the game: the longest matching path suffix wins; a unique file name matches anywhere; Deltarune chapter hints (`chapter2_windows/…`) decide the chapter; variants (two versions of one file) become a question; docs and executables are skipped; `.xdelta` patches are matched to their target by the checksum stored in the patch.
4. **Return a plan** with operations, warnings and questions → shown in the install dialog.

## Confirm (`modService.confirm`, inside the instance lock)
1. Store the mod's files in the **content-addressed mod store** (`mods/`, by SHA-256).
2. Save originals of files about to change into the instance's **originals store**.
3. **Rebuild** (`applier.ts`): compute the final content of every affected path = originals + all *enabled* mods in load order, in a staging folder; write the journal `txn.json`; move the results in; delete the journal.
4. Record the mod, its files and history in the database.

## Why "rebuild" instead of "copy over"?
Because enabling, disabling, reordering and uninstalling are all the same operation: rebuild the affected paths from originals + enabled mods. That is what makes disabling a mod *really* restore the file (an end-to-end test checks the bytes on disk).

## Crashes
At start-up, `recoverInterrupted()` finds a leftover `txn.json` and finishes or rolls back.

Feature note: [[Mod Management]] · Patches: `vcdiff.ts` implements RFC 3284 plus xdelta3's checksum rules.

---

*Made by Crumbs + 21kid*
