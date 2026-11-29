/**
 * Community server database (node:sqlite) and schema migrations.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        verified INTEGER NOT NULL DEFAULT 0,
        bio TEXT NOT NULL DEFAULT '',
        links_json TEXT NOT NULL DEFAULT '[]',
        avatar_image_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE TABLE files (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        size INTEGER NOT NULL,
        file_name TEXT NOT NULL,
        format TEXT NOT NULL,
        validation_json TEXT NOT NULL,
        downloads INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE images (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE mods (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        name TEXT NOT NULL,
        summary TEXT NOT NULL,
        description TEXT NOT NULL,
        game_id TEXT NOT NULL,
        category TEXT NOT NULL,
        license TEXT NOT NULL,
        known_issues TEXT NOT NULL DEFAULT '',
        dependencies_json TEXT NOT NULL DEFAULT '[]',
        install_method TEXT NOT NULL DEFAULT 'auto',
        status TEXT NOT NULL,
        status_reason TEXT,
        thumbnail_image_id TEXT,
        downloads INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT
      );
      CREATE INDEX idx_mods_status ON mods(status, game_id);
      CREATE TABLE mod_versions (
        id TEXT PRIMARY KEY,
        mod_id TEXT NOT NULL REFERENCES mods(id) ON DELETE CASCADE,
        version TEXT NOT NULL,
        changelog TEXT NOT NULL DEFAULT '',
        compatible_json TEXT NOT NULL DEFAULT '[]',
        file_id TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE mod_images (mod_id TEXT NOT NULL, image_id TEXT NOT NULL, sort INTEGER NOT NULL);
      CREATE TABLE modpacks (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        name TEXT NOT NULL,
        summary TEXT NOT NULL,
        description TEXT NOT NULL,
        game_id TEXT NOT NULL,
        chapter INTEGER,
        status TEXT NOT NULL,
        status_reason TEXT,
        thumbnail_image_id TEXT,
        downloads INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT
      );
      CREATE TABLE modpack_versions (
        id TEXT PRIMARY KEY,
        modpack_id TEXT NOT NULL REFERENCES modpacks(id) ON DELETE CASCADE,
        version TEXT NOT NULL,
        changelog TEXT NOT NULL DEFAULT '',
        compatible_json TEXT NOT NULL DEFAULT '[]',
        manifest_json TEXT NOT NULL,
        file_id TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE modpack_images (modpack_id TEXT NOT NULL, image_id TEXT NOT NULL, sort INTEGER NOT NULL);
      CREATE TABLE reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        resolution_note TEXT,
        resolved_by TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE announcements (
        id TEXT PRIMARY KEY,
        author_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE download_log (
        file_id TEXT NOT NULL,
        client_hash TEXT NOT NULL,
        day TEXT NOT NULL,
        PRIMARY KEY (file_id, client_hash, day)
      );
      CREATE TABLE activity (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        at TEXT NOT NULL
      );
    `
  }
];

export class ServerDb {
  readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    if (file !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const current = Number((this.db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value?: string } | undefined)?.value ?? 0);
    for (const m of MIGRATIONS.filter((x) => x.version > current)) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(m.sql);
        this.db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(m.version));
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  run(sql: string, ...p: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...p).changes);
  }
  get<T>(sql: string, ...p: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...p) as T | undefined;
  }
  all<T>(sql: string, ...p: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...p) as T[];
  }
  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
  close(): void {
    this.db.close();
  }
}
/* Made by Crumbs + 21kid */
