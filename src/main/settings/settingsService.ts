/**
 * Loads, validates, saves and broadcasts application settings.
 * The whole settings object is one JSON document in the "settings" table.
 */
import { readFile } from 'node:fs/promises';
import { DEFAULT_SETTINGS, mergeSettings, sanitizeSettings, type DeepPartial, type Settings } from '@shared/settings';
import { UnderuneError } from '@shared/errors';
import type { Database } from '../db/database';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import { nowIso, writeFileAtomic } from '../core/fsx';

type ChangeListener = (next: Settings, previous: Settings) => void;

export class SettingsService {
  private current: Settings;
  private listeners = new Set<ChangeListener>();

  constructor(private readonly db: Database, private readonly events: EventBus, private readonly log: Logger) {
    this.current = this.load();
  }

  private load(): Settings {
    const row = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'app'");
    if (!row) return structuredClone(DEFAULT_SETTINGS);
    try {
      return sanitizeSettings(JSON.parse(row.value));
    } catch (err) {
      this.log.warn('Stored settings were unreadable; defaults restored (old value kept as app.corrupt)', { error: String(err) });
      this.db.run(
        "INSERT INTO settings (key, value, updated_at) VALUES ('app.corrupt', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        row.value,
        nowIso()
      );
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  private save(next: Settings): void {
    this.db.run(
      "INSERT INTO settings (key, value, updated_at) VALUES ('app', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      JSON.stringify(next),
      nowIso()
    );
  }

  get(): Settings {
    return structuredClone(this.current);
  }

  update(patch: DeepPartial<Settings>): Settings {
    const previous = this.current;
    const next = mergeSettings(previous, patch);
    this.save(next);
    this.current = next;
    this.events.emit('settings.changed', this.get());
    for (const l of this.listeners) {
      try {
        l(this.get(), previous);
      } catch (err) {
        this.log.error('Settings listener failed', { error: String(err) });
      }
    }
    return this.get();
  }

  reset(): Settings {
    // Keep remembered game locations - resetting preferences should not "lose" the games.
    const keep = { games: { manualPaths: this.current.games.manualPaths } };
    const previous = this.current;
    this.current = mergeSettings(structuredClone(DEFAULT_SETTINGS), keep);
    this.save(this.current);
    this.events.emit('settings.changed', this.get());
    for (const l of this.listeners) l(this.get(), previous);
    return this.get();
  }

  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async exportTo(path: string): Promise<void> {
    const doc = { format: 'underune-settings', version: 1, exportedAt: nowIso(), settings: this.current };
    await writeFileAtomic(path, JSON.stringify(doc, null, 2));
  }

  async importFrom(path: string): Promise<Settings> {
    let doc: unknown;
    try {
      doc = JSON.parse(await readFile(path, 'utf8'));
    } catch {
      throw new UnderuneError('INVALID_INPUT', 'That file is not a valid Underune settings export.');
    }
    const d = doc as { format?: string; settings?: unknown };
    if (d?.format !== 'underune-settings' || !d.settings) {
      throw new UnderuneError('INVALID_INPUT', 'That file is not a valid Underune settings export.');
    }
    const previous = this.current;
    this.current = sanitizeSettings(d.settings);
    this.save(this.current);
    this.events.emit('settings.changed', this.get());
    for (const l of this.listeners) l(this.get(), previous);
    return this.get();
  }
}
/* Made by Crumbs + 21kid */
