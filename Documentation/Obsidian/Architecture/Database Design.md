---
tags: [architecture, database]
---
# Database Design

Underune uses **SQLite** through Node's built-in `node:sqlite` (`src/main/db/database.ts`). The file is `underune.db` in the data folder.

## Tables (migration 1, `db/migrations.ts`)
| Table | Holds |
|---|---|
| `meta` | schema version |
| `settings` | one JSON document (`key = 'app'`), sanitised on every read — see [[How the Database Works]] |
| `game_installs` | detected installation per game: path, source, status, version, build, chapters, verification |
| `steam_libraries` | every Steam library folder found |
| `scan_reports` | result of each Steam scan (duration, warnings) |
| `instances` | name, game, folder, save mode, chosen chapter, default flag, modpack |
| `installed_mods` | per instance: source, ids, version, files, enabled, load order, checksum |
| `mod_history` | install/update/uninstall/enable/disable log shown in My Mods |
| `installed_modpacks` | which pack is in which instance |
| `downloads` | queue and history: URL, size, progress, checksum, state |
| `backups` | restore points |
| `launches` | play history (Recently played) |
| `notifications` | in-app notifications |
| `secrets` | the community sign-in token, **encrypted** with Windows DPAPI via Electron safeStorage |

## Safety
- **Migrations** are versioned and run in a transaction. Before migrating, the database file is copied as a backup.
- **Corruption**: if the file is not a valid database, it is moved aside as `underune.db.corrupt-<timestamp>` and a fresh database is created — nothing is silently deleted.
- Foreign keys are on; the journal mode is WAL.
- **Settings** never crash the app: unknown or invalid values fall back to defaults field by field. Old settings are upgraded once (palette version 3: an old default accent becomes "theme colour").

## Not in the database
Game files, mod files and saves are files on disk (`instances/`, `mods/`, `save-vault/`). The database only stores what they are and where they are.

---

*Made by Crumbs + 21kid*
