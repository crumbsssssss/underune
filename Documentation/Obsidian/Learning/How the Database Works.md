---
tags: [learning, database]
---
# How the Database Works

## Opening
`db/database.ts` opens `underune.db` with `node:sqlite`, turns on WAL and foreign keys, then runs migrations.

## Migrations
`db/migrations.ts` is a list of `{ version, up }`. The `meta` table remembers the current version. Before applying new migrations the file is copied to a backup; each migration runs in a transaction. **To change the schema, add a new migration — never edit an old one.**

## Using it
Small helpers: `db.get<T>(sql, ...params)`, `db.all<T>()`, `db.run()`, `db.transaction(fn)`. Always use `?` parameters, never string concatenation (SQL injection).

## Settings are JSON
One row (`key = 'app'`) holds all settings as JSON. `sanitizeSettings` merges it with defaults and validates every field, so a broken value only resets that field. Changing the shape? Update `Settings`, `DEFAULT_SETTINGS` and `sanitizeSettings` together, and add a test like "repairs invalid stored settings field by field".

## Secrets
The `secrets` table stores the community token as `enc:<base64>` (DPAPI-encrypted via Electron safeStorage). Decrypted values are cached in memory only.

Design reference: [[Database Design]]

---

*Made by Crumbs + 21kid*
