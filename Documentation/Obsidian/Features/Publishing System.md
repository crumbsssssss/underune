---
tags: [feature, publishing]
---
# Publishing System

![[23-publish-wizard-validation.png]]

## Publish a mod (wizard)
1. **Basics** — name, summary, game, category, version.
2. **Files** — the mod archive (zip/7z/rar) or a single `.xdelta`. It is **checked immediately**: format, size, dangerous files, executables, `data.win`, manifest. "Ready to publish" only when it passes.
3. **Details** — description, compatible game versions, dependencies, license, changelog, known issues, preview image and screenshots.
4. **Preview** → upload with progress → **submitted for review**.

Moderators approve or reject (with a reason). Statuses: draft → pending → approved / rejected / withdrawn. New versions go through review again.

## Create patch
Publish → *Create patch* turns an original file and your modified file into an **xdelta (VCDIFF)** patch with Underune's built-in encoder, so you can share `data.win` changes without sharing the game.

## My listings
All your mods and packs with status, versions and genuine download counts; withdraw or upload a new version.

## Optional `underune-mod.json`
A manifest in the archive can say exactly where each file goes; without it Underune matches files to the game automatically.

Related: [[Community Platform]] · [[Mod Management]]

---

*Made by Crumbs + 21kid*
