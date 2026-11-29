---
tags: [feature, deltarune]
---
# Deltarune Integration

- **Steam app** 1671210, executable `DELTARUNE.exe`, GameBanana game 6755.
- **Layout:** a root `data.win` (the chapter select) plus `chapterN_windows/data.win` for every chapter, and a shared `mus/` folder. Chapters are **detected from disk** — the test machine has five.
- **Version** `1.52` read from the chapter data.
- **Chapter titles** come from the game's own strings: The Beginning, A Cyber's World, Late Night, Prophecy. Chapter 5 has no title in the game data, so Underune shows "Title not named in game data" instead of inventing one.
- **Separate saves:** `LOCALAPPDATA` is redirected to the instance's `saves` folder (verified). Several Deltarune instances can run at the same time.
- **Mods** can target one chapter; the installer asks which chapter when a file could belong to several.

## Deltarune Demo
- Separate Steam app (1690940) with its own instances, mods and settings — never mixed with the full game.
- Settings → Games: *Show the Deltarune Demo*, *Use the demo when the full game is missing*, *Install via Steam*, *Locate demo…*.
- The chapter selector shows only the chapters the demo actually contains.

Related: [[Chapter Selection]] · [[Steam Detection]]

---

*Made by Crumbs + 21kid*
