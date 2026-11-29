---
tags: [learning, chapters]
---
# How Chapter Selection Works

## Finding chapters
`CHAPTER_FOLDER_PATTERN = /^chapter(\d{1,2})_windows$/i` matches folders inside the Deltarune install. Each folder's `data.win` is opened with the GameMaker reader; a valid GEN8 chunk means the chapter is available. The title comes from the root `data.win` strings (four known titles today); a chapter without a title is labelled honestly.

## Launching a chapter
How do we know the right arguments? By reading what the game itself does. The chapter select's code contains `game_change("/chapterN_windows", "-game data.win launcher")`. The chapter's start-up code checks for the word `launcher` in its parameters and then loads music from `../mus/`.

So Underune runs: working folder `chapterN_windows`, command `DELTARUNE.exe -game data.win launcher` (`DELTARUNE_CHAPTER_ARGS` in `src/shared/games.ts`).

## Proof
On the real game: window title "DELTARUNE Chapter 2", and the log had **zero** "could not find file mus/…" errors (without `launcher` there were). Chapters are never claimed launchable without that kind of evidence.

Feature note: [[Chapter Selection]]

---

*Made by Crumbs + 21kid*
