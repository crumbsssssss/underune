/**
 * Backups & restore points.
 *
 * Two kinds of protection exist per instance:
 *  - "originals": automatic, permanent backups of every game file a mod
 *    ever touched (see mods/storage.ts OriginalsStore). Always listed first.
 *  - restore points: a snapshot of the instance's mod list (with load order
 *    and enabled state) plus a copy of its separate saves. Restoring
 *    rebuilds the files from stored payloads - nothing has to be downloaded.
 * Restore points are created manually and automatically before modpack
 * installs and mod updates (configurable), and pruned to a maximum count.
 */
import { join } from 'node:path';
import { UnderuneError } from '@shared/errors';
import type { BackupInfo, Instance, InstalledMod } from '@shared/types';
import type { Database } from '../db/database';
import { fromJson, toJson } from '../db/database';
import type { AppPaths } from '../core/paths';
import { instanceBackupDir } from '../core/paths';
import type { Logger } from '../core/logger';
import type { EventBus } from '../core/events';
import type { SettingsService } from '../settings/settingsService';
import type { InstanceManager } from '../instances/instanceManager';
import type { ModService } from '../mods/modService';
import { OriginalsStore } from '../mods/storage';
import { copyTree, dirSize, newId, nowIso, pathExists, removeTree, walkFiles } from '../core/fsx';

interface BackupRow {
  id: string;
  instance_id: string;
  kind: 'restore-point';
  label: string;
  created_at: string;
  size_bytes: number;
  file_count: number;
  mod_count: number;
  state_json: string;
}

export class BackupService {
  constructor(
    private readonly db: Database,
    private readonly paths: AppPaths,
    private readonly instances: InstanceManager,
    private readonly mods: ModService,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly log: Logger
  ) {}

  private pointDir(instanceId: string, backupId: string): string {
    return join(instanceBackupDir(this.paths, instanceId), 'points', backupId);
  }

  async list(instanceId: string): Promise<BackupInfo[]> {
    const instance = this.instances.get(instanceId);
    const originals = await new OriginalsStore(instanceBackupDir(this.paths, instanceId), instance.gamePath).list();
    const out: BackupInfo[] = [];
    if (originals.length) {
      out.push({
        id: `originals:${instanceId}`,
        instanceId,
        kind: 'originals',
        label: 'Original game files',
        createdAt: instance.createdAt,
        sizeBytes: originals.reduce((n, o) => n + o.size, 0),
        fileCount: originals.length,
        modCount: 0
      });
    }
    for (const r of this.db.all<BackupRow>('SELECT * FROM backups WHERE instance_id = ? ORDER BY created_at DESC', instanceId)) {
      out.push({ id: r.id, instanceId, kind: 'restore-point', label: r.label, createdAt: r.created_at, sizeBytes: r.size_bytes, fileCount: r.file_count, modCount: r.mod_count });
    }
    return out;
  }

  async createRestorePoint(instanceId: string, label: string): Promise<BackupInfo> {
    const instance = this.instances.get(instanceId);
    const mods = this.mods.installed({ instanceId });
    const id = newId();
    const dir = this.pointDir(instanceId, id);
    let fileCount = 0;
    if (instance.saveMode === 'isolated' && (await pathExists(instance.savesPath))) {
      await copyTree(instance.savesPath, join(dir, 'saves'));
      fileCount = (await walkFiles(join(dir, 'saves'))).length;
    }
    const size = await dirSize(dir);
    const clean = (label || '').trim().slice(0, 80) || `Restore point ${new Date().toLocaleString()}`;
    this.db.run(
      'INSERT INTO backups (id, instance_id, kind, label, created_at, size_bytes, file_count, mod_count, state_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, instanceId, 'restore-point', clean, nowIso(), size, fileCount, mods.length, toJson(mods)
    );
    await this.prune(instanceId);
    this.log.info('Restore point created', { instance: instance.name, label: clean, mods: mods.length });
    return (await this.list(instanceId)).find((b) => b.id === id)!;
  }

  private async prune(instanceId: string): Promise<void> {
    const max = this.settings.get().backups.maxRestorePoints;
    const rows = this.db.all<BackupRow>('SELECT * FROM backups WHERE instance_id = ? ORDER BY created_at DESC', instanceId);
    for (const r of rows.slice(max)) await this.delete(r.id);
  }

  async restore(backupId: string): Promise<Instance> {
    if (backupId.startsWith('originals:')) {
      const instanceId = backupId.slice('originals:'.length);
      await this.mods.restoreOriginalFiles(instanceId);
      return this.instances.get(instanceId);
    }
    const row = this.db.get<BackupRow>('SELECT * FROM backups WHERE id = ?', backupId);
    if (!row) throw new UnderuneError('NOT_FOUND', 'That restore point no longer exists.');
    const instance = this.instances.get(row.instance_id);
    const snapshot = fromJson<InstalledMod[]>(row.state_json, []);
    await this.mods.applySnapshot(row.instance_id, snapshot);
    const savesCopy = join(this.pointDir(row.instance_id, backupId), 'saves');
    if (instance.saveMode === 'isolated' && (await pathExists(savesCopy))) {
      await this.instances.withLock(row.instance_id, 'restore saves', async () => {
        await removeTree(instance.savesPath);
        await copyTree(savesCopy, instance.savesPath);
      });
    }
    this.db.run(
      'INSERT INTO mod_history (instance_id, instance_name, mod_name, action, at, details) VALUES (?, ?, ?, ?, ?, ?)',
      row.instance_id, instance.name, `${snapshot.length} mods`, 'restore', nowIso(), `Restore point "${row.label}"`
    );
    this.events.emit('mods.changed', { instanceId: row.instance_id });
    this.log.info('Restore point applied', { instance: instance.name, label: row.label });
    return this.instances.get(row.instance_id);
  }

  async delete(backupId: string): Promise<void> {
    if (backupId.startsWith('originals:')) throw new UnderuneError('INVALID_INPUT', 'The original-file backups are needed to uninstall mods safely and cannot be deleted.');
    const row = this.db.get<BackupRow>('SELECT * FROM backups WHERE id = ?', backupId);
    if (!row) return;
    this.db.run('DELETE FROM backups WHERE id = ?', backupId);
    await removeTree(this.pointDir(row.instance_id, backupId));
    await this.mods.collectGarbage();
  }
}
/* Made by Crumbs + 21kid */
