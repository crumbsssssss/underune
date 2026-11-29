---
tags: [glossary]
---
# Glossary

**ACF / app manifest** — Steam's `appmanifest_<appid>.acf` file in a library's `steamapps` folder. It says where a game is installed (`installdir`), its build id and whether it is fully installed (`StateFlags`). See [[How Steam Detection Works]].

**App id** — Steam's number for a game: Undertale `391540`, Deltarune `1671210`, Deltarune Demo `1690940`.

**Chapter folder** — `chapterN_windows` inside the Deltarune folder; each holds that chapter's own `data.win`.

**Content-addressed store** — Underune's mod store keeps every file under the SHA-256 of its content, so identical files are stored once. See [[Mod Management]].

**data.win** — GameMaker's packed game data (code, sprites, text). Mods that change it are distributed as xdelta patches, never as full copies.

**Electron** — runs a web UI (Chromium) with a Node.js "main process". Underune's UI is React; its logic runs in the main process. See [[Architecture Overview]].

**GEN8 / STRG** — chunks inside `data.win`. GEN8 holds the game name and window title; STRG holds all strings, including the version number. See [[How Chapter Selection Works]].

**Instance** — a private copy of a game with its own mods, mod order and (where possible) saves. See [[How Instances Work]].

**IPC** — inter-process communication: how the UI asks the main process to do things (one channel, `underune:invoke`). See [[Frontend Architecture]].

**Journal (`txn.json`)** — a small file written before Underune changes an instance's files, so an interrupted install can be finished or undone at the next start. See [[How Mod Installation Works]].

**Load order** — mods applied later win when two mods change the same file.

**Modpack** — a list of mods installed together, all-or-nothing. `.underunepack` is the shareable file format. See [[Modpack Management]].

**Originals store** — the per-instance backup of every game file a mod changed, so the original can always be restored.

**Restore point** — a snapshot of an instance's mod list and settings you can go back to. See [[Backup System]].

**Save swap** — how Undertale instances get separate saves: Underune moves the real save folder aside while the instance runs and puts it back afterwards (crash-safe). See [[Undertale Integration]].

**Theme** — one of Purple (default), Cherry Blossom, Night Blossom, Pure White, Crimson. See [[Themes]].

**VDF** — Valve's text format used by `libraryfolders.vdf` and `.acf` files.

**Vanilla** — the original, unmodified game, started from its Steam folder.

**VCDIFF / xdelta** — a binary patch format (RFC 3284) that describes how to turn one file into another. Underune reads and writes it. See [[Publishing System]].

---

*Made by Crumbs + 21kid*
