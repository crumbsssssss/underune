---
tags: [learning, launch]
---
# How Game Launching Works

## A launch is a plan first
`Launcher.plan(request)` answers: which executable, which working folder, which arguments, which environment, which save strategy. Nothing runs until the plan is valid. This makes launches **testable** without starting games (tests check plans and use a fake spawner).

| Target | Executable | Folder | Args | Saves |
|---|---|---|---|---|
| Undertale vanilla | Steam folder `UNDERTALE.exe` | game folder | – | real |
| Undertale instance | instance copy | instance game | – | swap (separate) or real |
| Deltarune chapter N | `DELTARUNE.exe` | `chapterN_windows` | `-game data.win launcher` | `LOCALAPPDATA` redirect (separate) |
| Via Steam | `steam://rungameid/<appid>` | – | – | real |

## Starting
`start()` checks for conflicts (already running, save swap in use, Steam not running for Undertale instances), writes `steam_appid.txt` when needed, starts the process with `spawn` (no shell, output ignored) and records it in `launches`. A tracked process appears in the Activity list until it exits; *Stop* ends it.

## Why `steam_appid.txt`?
Steam games call `SteamAPI_RestartAppIfNecessary`. In a copied folder Steam would relaunch the original game. The file tells the Steam API which app this is, so the copy runs itself — verified on the real game.

Feature note: [[Game Launching]] · Related: [[How Chapter Selection Works]] · [[Undertale Integration]]

---

*Made by Crumbs + 21kid*
