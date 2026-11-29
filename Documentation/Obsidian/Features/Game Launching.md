---
tags: [feature, launch]
---
# Game Launching

**What the user sees:** a *Launch* button on each game card with a target picker (Vanilla or an instance). Running games appear in the sidebar Activity list with a Stop button; plays are listed under *Recently played*.

## Targets
- **Vanilla** — the original Steam folder, untouched. Optionally *through Steam* (Settings → Games) so Steam tracks playtime; chapter selection then goes through the game's own menu.
- **Instance** — the instance's own copy (`instances/<id>/game`).

## What happens on Launch (`launch/launcher.ts`)
1. A **plan** is built: executable, working folder, arguments, environment.
2. Checks: already running? another Undertale instance holding the save swap? Steam running (Undertale instances need it)?
3. Undertale instances get `steam_appid.txt` (re-created if missing).
4. Separate saves: Deltarune → `LOCALAPPDATA` points at the instance's `saves` folder; Undertale → save swap ([[Undertale Integration]]).
5. The process is started without a shell and tracked until it exits; nothing from mods is ever executed.

## Deltarune chapters
Chapter *N* starts `DELTARUNE.exe -game data.win launcher` inside `chapterN_windows` — exactly what the game's chapter select does. See [[Chapter Selection]].

Teaching note: [[How Game Launching Works]]

---

*Made by Crumbs + 21kid*
