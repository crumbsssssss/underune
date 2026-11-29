/**
 * SQLite database wrapper (Node's built-in `node:sqlite`, no native addons).
 *
 * Safety features:
 *  - WAL journal + busy timeout for crash-safe writes.
 *  - Before running migrations on an existing database, the file is copied
 *    to underune.db.bak-v<old version> so a failed upgrade can be undone.
 *  - If the file is corrupted (not a database / malformed), it is moved
 *    aside to underune.db.corrupt-<timestamp> and a fresh database is made;
 *    `recoveredFromCorruption` tells the app to notify the user.
 */
import { copyFileSync, existsSync, renameSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Logger } from '../core/logger';
import { LATEST_SCHEMA_VERSION, MIGRATIONS } from './migrations';

export type Row = Record<string, unknown>;
export type Param = SQLInputValue;

export class Database {
  private db!: DatabaseSync;
  recoveredFromCorruption: string | null = null;

  constructor(private readonly file: string, private readonly log: Logger) {
    this.open();
  }

  private open(): void {
    try {
      this.db = new DatabaseSync(this.file);
      // Touch the schema: throws "file is not a database" for corrupted files.
      this.db.prepare('PRAGMA schema_version').get();
    } catch (err) {
      if (this.file === ':memory:') throw err;
      const moved = `${this.file}.corrupt-${Date.now()}`;
      this.log.error('Database could not be opened; moving it aside and starting fresh', { error: String(err), moved });
      try {
        this.db?.close();
      } catch {
        /* ignore */
      }
      if (existsSync(this.file)) renameSync(this.file, moved);
      this.recoveredFromCorruption = moved;
      this.db = new DatabaseSync(this.file);
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (this.file !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  get schemaVersion(): number {
    const hasMeta = this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get();
    if (!hasMeta) return 0;
    const row = this.db.prepare("SELECT value FROM meta WHERE key='schema_version'").get() as { value?: string } | undefined;
    return row?.value ? Number(row.value) : 0;
  }

  private migrate(): void {
    const current = this.schemaVersion;
    if (current > LATEST_SCHEMA_VERSION) {
      this.log.warn('Database was created by a newer Underune version', { current, supported: LATEST_SCHEMA_VERSION });
      return;
    }
    const pending = MIGRATIONS.filter((m) => m.version > current);
    if (pending.length === 0) return;
    if (current > 0 && this.file !== ':memory:') {
      const backup = `${this.file}.bak-v${current}`;
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      copyFileSync(this.file, backup);
      this.log.info('Backed up database before migration', { backup });
    }
    for (const m of pending) {
      this.transaction(() => {
        this.db.exec(m.sql);
        this.db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
        this.db
          .prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
          .run(String(m.version));
      });
      this.log.info('Applied database migration', { version: m.version, description: m.description });
    }
  }

  run(sql: string, ...params: Param[]): { changes: number; lastInsertRowid: number } {
    const r = this.db.prepare(sql).run(...params);
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get<T = Row>(sql: string, ...params: Param[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }
}

/** JSON helpers for TEXT columns. */
export const toJson = (v: unknown): string => JSON.stringify(v ?? null);
export function fromJson<T>(v: unknown, fallback: T): T {
  if (typeof v !== 'string') return fallback;
  try {
    const parsed = JSON.parse(v);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}
/* Made by Crumbs + 21kid */
