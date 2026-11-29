---
tags: [architecture, backend]
---
# Backend Architecture

The "backend" is Electron's main process. `services.ts` builds every service once and passes dependencies in by hand, which keeps each service testable with fakes.

| Service | File | Job |
|---|---|---|
| SettingsService | `settings/settingsService.ts` | load/sanitise/save settings, change listeners |
| GameService | `games/gameService.ts` | Steam scan, verification, versions, artwork, demo/full logic — [[Steam Detection]] |
| InstanceManager | `instances/instanceManager.ts` | create/rename/duplicate/delete/default/verify, per-instance locks — [[Instance Management]] |
| Launcher | `launch/launcher.ts` | launch plans, spawning, Steam launches, process tracking, save swap — [[Game Launching]] |
| ModService | `mods/modService.ts` | prepare/confirm installs, enable/disable, order, uninstall, updates, recovery — [[Mod Management]] |
| DownloadManager | `downloads/downloadManager.ts` | queue, resume, retries, checksums — [[Download Manager]] |
| SourceRegistry | `sources/*.ts` | GameBanana, Game Jolt, Underune community browsing |
| ModpackService | `modpacks/modpackService.ts` | install/update/remove packs, import/export — [[Modpack Management]] |
| BackupService | `backups/backupService.ts` | restore points — [[Backup System]] |
| CommunityService | `community/communityService.ts` | accounts, publishing, moderation via the server — [[Community Platform]] |
| ImageProxy | `system/imageProxy.ts` | cached, allow-listed remote images |

## Cross-cutting pieces (`core/`)
- **Logger** — JSON lines in `logs/`, viewer in Settings → Advanced, secrets redacted.
- **EventBus** — typed events forwarded to the UI.
- **Tasks** — long jobs report progress to the Activity list.
- **Notifications** — in-app list plus Windows notifications when the window is in the background.
- **Errors** — `UnderuneError(code, message, { hint })` so the UI can show what to do next.

## Start-up order (`index.ts`)
1. Single-instance lock, data folder, services.
2. `underune-art://` protocol and IPC handlers.
3. Window (colours follow the theme).
4. Recover an interrupted Undertale save swap, clean temp files, finish or undo interrupted mod installs.
5. Steam scan (if enabled or never done).

## The community server (`server/`)
Plain `node:http` with a tiny router, its own SQLite database, scrypt password hashes, SHA-256-hashed session tokens, rate limits, upload validation shared with the app (`validatePublishFile`), moderation, reports and announcements. Built into `server/dist/underune-server.mjs`. See [[Community Platform]].

---

*Made by Crumbs + 21kid*
