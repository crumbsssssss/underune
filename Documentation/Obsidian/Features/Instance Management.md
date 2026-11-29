---
tags: [feature, instances]
---
# Instance Management

![[03-instances.png]]

- **Create** (Instances → *Create Instance*): name, game, separate or shared saves, starting chapter, default flag. The game is copied into `instances/<id>/game`; Undertale copies get `steam_appid.txt`.
- **Rename, duplicate** (copies game files, mods, mod settings and saves), **set as default**, **delete** (with a clear warning; the original game is never touched), **verify**, open game/saves folders.
- **Default instance** is pre-selected on Home.
- **Locks:** an instance that is being changed (installing mods, copying) is marked *Busy*; a running instance cannot be deleted or duplicated.
- **Running several:** Deltarune instances can run together; Undertale instances with separate saves one at a time (see [[Undertale Integration]]). Shared-save instances share the real save folder, and the UI warns about it.

Teaching note: [[How Instances Work]] · Code: `src/main/instances/instanceManager.ts`

---

*Made by Crumbs + 21kid*
