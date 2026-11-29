---
tags: [overview]
---
# Project Overview

## The problem
Modding Undertale and Deltarune by hand means copying files into the real Steam folder, keeping backups yourself, guessing which `data.win` a patch belongs to, and hoping nothing breaks your saves. Deltarune also has several chapters, each with its own game data, which makes manual modding harder.

## What Underune does
- **Finds the games** through Steam (registry, every library folder, app manifests) and verifies the files — see [[Steam Detection]].
- **Plays vanilla or instances.** An instance is a private copy of the game with its own mods and, where possible, its own saves — see [[Instance Management]].
- **Starts Deltarune chapters directly**, using the same mechanism as the game's own chapter select — see [[Chapter Selection]].
- **Installs mods in one click** from GameBanana, Game Jolt, an Underune community server or a local file: download → verify → analyse → back up → apply → verify, with rollback — see [[Mod Management]].
- **Modpacks** install many mods together, all-or-nothing — see [[Modpack Management]].
- **Community**: accounts, creator profiles, publishing with moderation, genuine download counts — see [[Community Platform]] and [[Publishing System]].
- **Supports the official Deltarune Demo** separately from the full game.
- **Five themes**: Purple (default), Cherry Blossom, Night Blossom, Pure White and Crimson — see [[Themes]].

## Principles (from the product spec)
- Never modify the user's real game installation. Mods go into instances.
- Never distribute game files. Mods that change `data.win` are shipped as **xdelta patches**.
- Never run anything from a mod archive. Executables and scripts are blocked.
- Never invent data: no fake download counts, followers or verification badges; no claims that a chapter launch works unless it was verified.
- Never log passwords or tokens.

## Who made it
Underune is credited to **Crumbs and 21kid** ("Made By Crumbs And 21kid" footer in the app and installer).

## Status
Version **0.1.0**. Windows x64 installer: `release/Underune-Setup-0.1.0.exe`. See [[Release Notes]] and [[Development Roadmap]].

---

*Made by Crumbs + 21kid*
