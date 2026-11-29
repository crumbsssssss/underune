---
tags: [adr, decisions]
---
# Architecture Decision Records

Each record: the situation, the decision, and its consequences. Related: [[Architecture Overview]] · [[Development Journal]]

## ADR-001 — Electron + React + TypeScript
**Context.** Desktop app for Windows first, rich UI, needs file system, processes and the registry. Node, Python and .NET were installed; Rust and git were not.
**Decision.** Electron 45 with React 19 and TypeScript, built by electron-vite.
**Consequences.** One language end to end; large installer (~110 MB) because Chromium is bundled; the UI is sandboxed and only talks to the main process through a typed bridge.

## ADR-002 — Node's built-in `node:sqlite`
**Context.** Need a real database with migrations, but native modules complicate Electron packaging.
**Decision.** Use `node:sqlite` (built into the Node inside Electron 45, verified: SQLite 3.53.4).
**Consequences.** No native build step; the database is a single file `underune.db` with versioned migrations and an automatic backup before each migration. See [[Database Design]].

## ADR-003 — Instances are full copies of the game
**Context.** Mods must never touch the Steam installation, and several setups should coexist.
**Decision.** Each instance copies the game into `instances/<id>/game`. Mods are applied to the copy.
**Consequences.** Uses disk space (Deltarune ≈ 850 MB per instance) but is simple, robust and fully isolated. Undertale copies need `steam_appid.txt` (verified experimentally). See [[Instance Management]].

## ADR-004 — Deltarune chapters start with `-game data.win launcher`
**Context.** The spec forbids inventing launch arguments.
**Decision.** Use the exact mechanism the game's own chapter select uses, found by reading the game's string constants and confirmed by window title and zero audio errors.
**Consequences.** Chapter launch works for every chapter folder that exists on disk; nothing is hard-coded. See [[Chapter Selection]].

## ADR-005 — Separate saves: redirect for Deltarune, swap for Undertale
**Context.** Deltarune honours a redirected `LOCALAPPDATA`; Undertale's older runner does not.
**Decision.** Redirect for Deltarune; a journaled save *swap* for Undertale.
**Consequences.** Deltarune instances can run side by side; Undertale instances with separate saves run one at a time. See [[Undertale Integration]].

## ADR-006 — data.win changes only as xdelta patches
**Context.** Distributing modified `data.win` files redistributes the game.
**Decision.** Publishing rejects `data.win`; Underune includes a VCDIFF encoder ("Create patch") and decoder.
**Consequences.** Legal-safe distribution; patches only apply to the exact game version they were made from, which Underune checks by checksum.

## ADR-007 — Never execute mod content
**Decision.** Archives are read in memory (yauzl for zip, 7-Zip compiled to WebAssembly for 7z/rar). Executables, scripts and installers are blocked, paths are validated.
**Consequences.** Some mods that ship their own installer cannot be installed automatically — Underune says so instead of running them. See [[Security Architecture]].

## ADR-008 — Self-hostable community server
**Decision.** A small Node server (`server/`) with its own SQLite database, scrypt passwords, hashed session tokens and a moderation queue.
**Consequences.** No vendor lock-in and no fake data; users must point Underune at a server. See [[Community Platform]].

## ADR-009 — Themes as design tokens
**Context.** The look changed from purple to cherry blossom and back, then gained a Crimson theme.
**Decision.** Every colour is a CSS custom property (`tokens.css`); themes only override tokens, including `--rgb-*` triplets used in translucent colours. The accent colour is optional (null = the theme's own).
**Consequences.** New themes are one block of tokens plus a preview; no component knows about specific themes. See [[Themes]].

## ADR-010 — NSIS installer, per-user by default
**Decision.** electron-builder NSIS, assisted installer: choose "only me"/"everyone" and the folder; shortcuts; uninstaller; user data kept on uninstall. The unused electron-updater copy of the installer is removed by `build/installer.nsh`.
**Consequences.** No admin rights needed for a normal install. The installer is **unsigned**, so SmartScreen warns until a certificate is added.

---

*Made by Crumbs + 21kid*
