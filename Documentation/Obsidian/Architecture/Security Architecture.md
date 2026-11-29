---
tags: [architecture, security]
---
# Security Architecture

## The app window
- Renderer: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, no `<webview>`.
- One IPC channel; the main process checks the **sender** of every call.
- No navigation away from the app, no pop-up windows; external links open in the browser only if they are `https://` (allow-listed check).
- Production **Content-Security-Policy**: scripts only from the app, images only from the app, `data:` and `underune-art:`.

## Untrusted content (mods, archives, uploads)
- Archives are read **in memory**; nothing is extracted to a place where it could run.
- Rejected: path traversal (`..`), absolute paths, drive letters, device names (`CON`, `NUL`…), symlinks, duplicate names, password-protected archives, zip bombs (size/ratio limits).
- **Executables and scripts are blocked** (`.exe`, `.dll`, `.bat`, `.ps1`, `.js`, `.csx`, …) — this setting cannot be turned off.
- Popularity is never treated as trust.
- Downloads are verified against the source's checksum where one exists (GameBanana MD5, community SHA-256).

## Community
- Passwords: scrypt on the server; never stored by the app.
- Session token: SHA-256-hashed on the server; in the app encrypted with **Windows DPAPI** (Electron safeStorage, async API) and never logged.
- Servers must use `https://` (plain http only for localhost).
- Uploads are validated with the same rules as installs, plus "no data.win, no game copies".
- No impersonation: reserved names ("admin", "Underune Team"…), unique display names.
- Badges are honest: **nobody starts verified**, not even the first admin; only a moderator can verify a creator. Download counts are counted once per client per day.

## Logs
Tokens, passwords and `Authorization` headers are redacted by the logger.

## The real game installation
Only ever **read**. Automated tests use fake Steam folders in temp directories. See [[Testing Strategy]].

---

*Made by Crumbs + 21kid*
