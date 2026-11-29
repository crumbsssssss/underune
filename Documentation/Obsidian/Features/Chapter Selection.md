---
tags: [feature, deltarune, chapters]
---
# Chapter Selection

![[04-chapter-selector.png]]

**What the user sees:** *Select Chapter* on the Deltarune card opens a grid: "In-game menu" (the game's own chapter select) plus one card per chapter found on disk, with its title and status. *Use this chapter* remembers the choice per target (Vanilla or each instance).

## How it works
- Chapters = `chapterN_windows` folders whose `data.win` is a valid GameMaker file. A broken one is shown as unavailable.
- Launch = `DELTARUNE.exe -game data.win launcher` with the working folder set to `chapterN_windows`. The word `launcher` tells the chapter it was started by the chapter select, so it finds its music in `../mus/` and returns to the chapter select correctly.
- This was **verified on the real game**: window title "DELTARUNE Chapter 2" and no missing-music errors ([[Development Journal]], experiment 3).
- Nothing is hard-coded: a future chapter folder appears automatically.

Teaching note: [[How Chapter Selection Works]] · Test: [[End-to-End Tests]] ("the chapter selector shows exactly the chapters of the installed game")

---

*Made by Crumbs + 21kid*
