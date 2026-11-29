/**
 * Instances = independent game environments.
 *
 * An instance is a private copy of the game's files plus its own save
 * folder, mod list and settings:
 *
 *   <data>/instances/<id>/game/   copy of the verified installation (mods go here)
 *   <data>/instances/<id>/saves/  this instance's saves (when "separate saves" is on)
 *   <data>/instances/<id>/instance.json  metadata copy for recovery
 *
 * Because every instance has its own copy, installing mods into one never
 * changes another instance or the original Steam installation ("Vanilla").
 */
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { GAMES, isGameId, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import { formatBytes } from '@shared/format';
import type { CreateInstanceInput, Instance, InstanceCheckReport, SaveMode } from '@shared/types';
import type { Database } from '../db/database';
import { fromJson, toJson } from '../db/database';
import type { AppPaths } from '../core/paths';
import { instanceDir, instanceGameDir, instanceSavesDir, instanceBackupDir } from '../core/paths';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { TaskReporter } from '../core/tasks';
import type { GameService, InstanceStats } from '../games/gameService';
import { copyTree, dirSize, ensureDir, freeSpace, isFile, newId, nowIso, pathExists, removeTree, writeFileAtomic } from '../core/fsx';
import { verifyInstallation } from '../games/verifier';

interface InstanceRow {
  id: string;
  name: string;
  game_id: GameId;
  created_at: string;
  updated_at: string;
  last_played_at: string | null;
  is_default: number;
  selected_chapter: number | null;
  save_mode: SaveMode;
  status: Instance['status'];
  source_path: string;
  source_build_id: string | null;
  size_bytes: number;
  notes: string;
  modpack_json: string | null;
  mod_count?: number;
  enabled_count?: number;
}

const NAME_MAX = 60;

export class InstanceManager {
  /** Instances with an operation in progress (install, copy, delete...). */
  private busy = new Set<string>();
  /** Set by the launcher so we never modify files of a running game. */
  isRunning: (instanceId: string) => boolean = () => false;

  constructor(
    private readonly db: Database,
    private readonly paths: AppPaths,
    private readonly games: GameService,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly tasks: TaskReporter
  ) {
    // Instances stuck in "creating" (app closed mid-copy) are cleaned up.
    for (const row of this.db.all<InstanceRow>("SELECT * FROM instances WHERE status = 'creating'")) {
      this.log.warn('Removing an instance whose creation was interrupted', { id: row.id, name: row.name });
      this.db.run('DELETE FROM instances WHERE id = ?', row.id);
      void removeTree(instanceDir(this.paths, row.id));
    }
  }

  // ------------------------------------------------------------ mapping

  private toInstance(r: InstanceRow): Instance {
    return {
      id: r.id,
      name: r.name,
      gameId: r.game_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      lastPlayedAt: r.last_played_at,
      isDefault: r.is_default === 1,
      selectedChapter: r.selected_chapter,
      saveMode: r.save_mode,
      status: this.busy.has(r.id) && r.status === 'ready' ? 'busy' : r.status,
      gamePath: instanceGameDir(this.paths, r.id),
      savesPath: instanceSavesDir(this.paths, r.id),
      sourcePath: r.source_path,
      sourceBuildId: r.source_build_id,
      sizeBytes: r.size_bytes,
      notes: r.notes,
      modCount: r.mod_count ?? 0,
      enabledModCount: r.enabled_count ?? 0,
      modpack: fromJson(r.modpack_json, null)
    };
  }

  private query(where = '', ...params: (string | number)[]): Instance[] {
    return this.db
      .all<InstanceRow>(
        `SELECT i.*, (SELECT COUNT(*) FROM installed_mods m WHERE m.instance_id = i.id) AS mod_count,
                (SELECT COUNT(*) FROM installed_mods m WHERE m.instance_id = i.id AND m.enabled = 1) AS enabled_count
         FROM instances i ${where} ORDER BY i.game_id, i.is_default DESC, i.name COLLATE NOCASE`,
        ...params
      )
      .map((r) => this.toInstance(r));
  }

  list(): Instance[] {
    return this.query();
  }

  get(id: string): Instance {
    const found = this.query('WHERE i.id = ?', id)[0];
    if (!found) throw new UnderuneError('NOT_FOUND', 'That instance no longer exists.');
    return found;
  }

  stats(gameId: GameId): InstanceStats {
    const row = this.db.get<{ c: number; m: number }>(
      'SELECT COUNT(*) AS c, (SELECT COUNT(*) FROM installed_mods WHERE game_id = ?) AS m FROM instances WHERE game_id = ? AND status = ?',
      gameId, gameId, 'ready'
    );
    const def = this.db.get<{ id: string }>('SELECT id FROM instances WHERE game_id = ? AND is_default = 1', gameId);
    return { count: Number(row?.c ?? 0), installedModCount: Number(row?.m ?? 0), defaultInstanceId: def?.id ?? null };
  }

  private changed(): void {
    this.events.emit('instances.changed', this.list());
    this.events.emit('games.changed', this.games.list());
  }

  // ------------------------------------------------------------ locking

  /** Runs `fn` while holding the instance lock; refuses if running or busy. */
  async withLock<T>(id: string, action: string, fn: () => Promise<T>): Promise<T> {
    if (this.isRunning(id)) {
      throw new UnderuneError('INSTANCE_RUNNING', `Close the game before you ${action}.`, { hint: 'Underune never changes files of a game that is running.' });
    }
    if (this.busy.has(id)) throw new UnderuneError('INSTANCE_BUSY', 'Another operation is still running on this instance. Please wait for it to finish.');
    this.busy.add(id);
    this.events.emit('instances.changed', this.list());
    try {
      return await fn();
    } finally {
      this.busy.delete(id);
      this.events.emit('instances.changed', this.list());
    }
  }

  isBusy(id: string): boolean {
    return this.busy.has(id);
  }

  // ------------------------------------------------------------ validation

  private validateName(name: string, gameId: GameId, exceptId?: string): string {
    const clean = (name ?? '').trim().replace(/\s+/g, ' ');
    if (!clean) throw new UnderuneError('INVALID_INPUT', 'Give the instance a name.');
    if (clean.length > NAME_MAX) throw new UnderuneError('INVALID_INPUT', `Instance names can be at most ${NAME_MAX} characters.`);
    if (/^vanilla$/i.test(clean)) throw new UnderuneError('INVALID_INPUT', '"Vanilla" is reserved for the original game. Choose another name.');
    const dupe = this.db.get<{ id: string }>(
      'SELECT id FROM instances WHERE game_id = ? AND name = ? COLLATE NOCASE AND id != ?',
      gameId, clean, exceptId ?? ''
    );
    if (dupe) throw new UnderuneError('INVALID_INPUT', `There is already a ${GAMES[gameId].title} instance called "${clean}".`);
    return clean;
  }

  private validateChapter(gameId: GameId, chapter: number | null): number | null {
    if (chapter === null || chapter === undefined) return null;
    if (!GAMES[gameId].hasChapters) throw new UnderuneError('INVALID_INPUT', `${GAMES[gameId].title} has no chapters.`);
    const inst = this.games.getInstallation(gameId);
    const c = inst.chapters.find((x) => x.number === chapter);
    if (!c || !c.available) throw new UnderuneError('CHAPTER_UNAVAILABLE', 'This chapter is not available through your installed Deltarune version.');
    return chapter;
  }

  // ------------------------------------------------------------ operations

  async create(input: CreateInstanceInput): Promise<Instance> {
    if (!isGameId(input.gameId)) throw new UnderuneError('INVALID_INPUT', 'Unknown game.');
    const gameId = input.gameId;
    const def = GAMES[gameId];
    const installation = this.games.requireInstalled(gameId);
    const name = this.validateName(input.name, gameId);
    const chapter = this.validateChapter(gameId, input.selectedChapter ?? null);
    const saveMode: SaveMode = input.saveMode === 'shared' ? 'shared' : 'isolated';

    const needed = await dirSize(installation.path!);
    const free = await freeSpace(this.paths.instances);
    if (free !== null && free < needed * 1.05 + 50 * 1024 * 1024) {
      throw new UnderuneError('IO', `Not enough free disk space: this instance needs about ${formatBytes(needed)}, but only ${formatBytes(free)} is free.`);
    }

    const id = newId();
    const now = nowIso();
    this.db.run(
      `INSERT INTO instances (id, name, game_id, created_at, updated_at, is_default, selected_chapter, save_mode, status, source_path, source_build_id, size_bytes, notes)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'creating', ?, ?, 0, '')`,
      id, name, gameId, now, now, chapter, saveMode, installation.path!, installation.version.steamBuildId
    );
    this.busy.add(id);
    const task = this.tasks.start(`Creating instance "${name}"`, `Copying ${def.title} files`);
    try {
      const gameDir = instanceGameDir(this.paths, id);
      const progress = await copyTree(installation.path!, gameDir, {
        onProgress: (p) => task.update(p.copiedBytes / Math.max(1, p.totalBytes), `${formatBytes(p.copiedBytes)} of ${formatBytes(p.totalBytes)}`)
      });
      if (def.needsSteamAppIdFile) await writeFile(join(gameDir, 'steam_appid.txt'), String(def.steamAppId), 'ascii');
      await ensureDir(instanceSavesDir(this.paths, id));
      const check = await verifyInstallation(def, gameDir, { manual: false });
      if (check.status !== 'installed') throw new UnderuneError('GAME_FILES_MISSING', `The copied game files could not be verified: ${check.problems[0]}`);
      const hasDefault = this.db.get('SELECT id FROM instances WHERE game_id = ? AND is_default = 1', gameId);
      this.db.transaction(() => {
        if (input.makeDefault) this.db.run('UPDATE instances SET is_default = 0 WHERE game_id = ?', gameId);
        this.db.run(
          "UPDATE instances SET status = 'ready', size_bytes = ?, is_default = ?, updated_at = ? WHERE id = ?",
          progress.copiedBytes, input.makeDefault || !hasDefault ? 1 : 0, nowIso(), id
        );
      });
      this.busy.delete(id);
      await this.writeMetadata(id);
      task.done(`${progress.copiedFiles} files copied`);
      this.log.info('Instance created', { id, name, gameId, bytes: progress.copiedBytes });
      return this.get(id);
    } catch (err) {
      task.fail((err as Error).message);
      this.db.run('DELETE FROM instances WHERE id = ?', id);
      await removeTree(instanceDir(this.paths, id));
      this.log.error('Instance creation failed and was rolled back', { name, error: String(err) });
      throw err;
    } finally {
      this.busy.delete(id);
      this.changed();
    }
  }

  async writeMetadata(id: string): Promise<void> {
    const i = this.get(id);
    await writeFileAtomic(
      join(instanceDir(this.paths, id), 'instance.json'),
      JSON.stringify({ format: 1, id: i.id, name: i.name, gameId: i.gameId, createdAt: i.createdAt, saveMode: i.saveMode, selectedChapter: i.selectedChapter }, null, 2)
    );
  }

  rename(id: string, name: string): Instance {
    const current = this.get(id);
    const clean = this.validateName(name, current.gameId, id);
    this.db.run('UPDATE instances SET name = ?, updated_at = ? WHERE id = ?', clean, nowIso(), id);
    void this.writeMetadata(id);
    this.changed();
    return this.get(id);
  }

  setDefault(id: string): Instance {
    const current = this.get(id);
    this.db.transaction(() => {
      this.db.run('UPDATE instances SET is_default = 0 WHERE game_id = ?', current.gameId);
      this.db.run('UPDATE instances SET is_default = 1, updated_at = ? WHERE id = ?', nowIso(), id);
    });
    this.changed();
    return this.get(id);
  }

  update(id: string, patch: { selectedChapter?: number | null; saveMode?: SaveMode; notes?: string }): Instance {
    const current = this.get(id);
    if (patch.saveMode !== undefined && patch.saveMode !== current.saveMode && this.isRunning(id)) {
      throw new UnderuneError('INSTANCE_RUNNING', 'Close the game before changing how its saves are stored.');
    }
    const chapter = patch.selectedChapter !== undefined ? this.validateChapter(current.gameId, patch.selectedChapter) : current.selectedChapter;
    const saveMode = patch.saveMode === 'shared' || patch.saveMode === 'isolated' ? patch.saveMode : current.saveMode;
    const notes = typeof patch.notes === 'string' ? patch.notes.slice(0, 2000) : current.notes;
    this.db.run('UPDATE instances SET selected_chapter = ?, save_mode = ?, notes = ?, updated_at = ? WHERE id = ?', chapter, saveMode, notes, nowIso(), id);
    void this.writeMetadata(id);
    this.changed();
    return this.get(id);
  }

  markPlayed(id: string): void {
    this.db.run('UPDATE instances SET last_played_at = ? WHERE id = ?', nowIso(), id);
    this.events.emit('instances.changed', this.list());
  }

  setModpack(id: string, modpack: Instance['modpack']): void {
    this.db.run('UPDATE instances SET modpack_json = ?, updated_at = ? WHERE id = ?', modpack ? toJson(modpack) : null, nowIso(), id);
  }

  async refreshSize(id: string): Promise<void> {
    const size = await dirSize(instanceGameDir(this.paths, id));
    this.db.run('UPDATE instances SET size_bytes = ? WHERE id = ?', size, id);
  }

  async duplicate(id: string, name: string): Promise<Instance> {
    const source = this.get(id);
    const clean = this.validateName(name, source.gameId);
    return this.withLock(id, 'duplicate this instance', async () => {
      const newIdValue = newId();
      const now = nowIso();
      const task = this.tasks.start(`Duplicating "${source.name}"`, 'Copying game files, saves and mods');
      this.db.run(
        `INSERT INTO instances (id, name, game_id, created_at, updated_at, is_default, selected_chapter, save_mode, status, source_path, source_build_id, size_bytes, notes, modpack_json)
         SELECT ?, ?, game_id, ?, ?, 0, selected_chapter, save_mode, 'creating', source_path, source_build_id, size_bytes, notes, modpack_json FROM instances WHERE id = ?`,
        newIdValue, clean, now, now, id
      );
      try {
        await copyTree(instanceDir(this.paths, id), instanceDir(this.paths, newIdValue), {
          onProgress: (p) => task.update(p.copiedBytes / Math.max(1, p.totalBytes), `${formatBytes(p.copiedBytes)} of ${formatBytes(p.totalBytes)}`)
        });
        if (await pathExists(instanceBackupDir(this.paths, id))) {
          await copyTree(instanceBackupDir(this.paths, id), instanceBackupDir(this.paths, newIdValue));
        }
        this.db.transaction(() => {
          const modIdMap = new Map<string, string>();
          for (const m of this.db.all<{ id: string }>('SELECT id FROM installed_mods WHERE instance_id = ?', id)) modIdMap.set(m.id, newId());
          for (const [oldId, nid] of modIdMap) {
            this.db.run(
              `INSERT INTO installed_mods (id, instance_id, game_id, source, source_mod_id, source_file_id, name, version, author, enabled, load_order,
                 installed_at, updated_at, page_url, thumbnail_url, archive_name, archive_sha256, remote_updated_at, files_json, warnings_json, modpack_install_id)
               SELECT ?, ?, game_id, source, source_mod_id, source_file_id, name, version, author, enabled, load_order, installed_at, ?, page_url,
                 thumbnail_url, archive_name, archive_sha256, remote_updated_at, files_json, warnings_json, NULL
               FROM installed_mods WHERE id = ?`,
              nid, newIdValue, now, oldId
            );
          }
          this.db.run("UPDATE instances SET status = 'ready' WHERE id = ?", newIdValue);
        });
        await this.writeMetadata(newIdValue);
        task.done();
        this.log.info('Instance duplicated', { from: id, to: newIdValue });
        return this.get(newIdValue);
      } catch (err) {
        task.fail((err as Error).message);
        this.db.run('DELETE FROM instances WHERE id = ?', newIdValue);
        await removeTree(instanceDir(this.paths, newIdValue));
        await removeTree(instanceBackupDir(this.paths, newIdValue));
        throw err;
      } finally {
        this.changed();
      }
    });
  }

  async delete(id: string): Promise<void> {
    const current = this.get(id);
    await this.withLock(id, 'delete this instance', async () => {
      this.db.transaction(() => {
        this.db.run('DELETE FROM installed_mods WHERE instance_id = ?', id);
        this.db.run('DELETE FROM installed_modpacks WHERE instance_id = ?', id);
        this.db.run('DELETE FROM backups WHERE instance_id = ?', id);
        this.db.run('DELETE FROM instances WHERE id = ?', id);
        if (current.isDefault) {
          const next = this.db.get<{ id: string }>(
            'SELECT id FROM instances WHERE game_id = ? ORDER BY last_played_at DESC, created_at DESC LIMIT 1',
            current.gameId
          );
          if (next) this.db.run('UPDATE instances SET is_default = 1 WHERE id = ?', next.id);
        }
      });
      await removeTree(instanceDir(this.paths, id));
      await removeTree(instanceBackupDir(this.paths, id));
      this.log.info('Instance deleted', { id, name: current.name });
    });
    this.changed();
  }

  /** Checks the instance's copy of the game (structure + game data). */
  async verify(id: string): Promise<InstanceCheckReport> {
    const i = this.get(id);
    const def = GAMES[i.gameId];
    const result = await verifyInstallation(def, i.gamePath, { manual: false });
    const problems = [...result.problems];
    if (def.needsSteamAppIdFile && !(await isFile(join(i.gamePath, 'steam_appid.txt')))) {
      problems.push('steam_appid.txt is missing; Steam would start the original game instead of this instance. Underune will recreate it on the next launch.');
    }
    if (result.status !== 'installed' && !problems.length) problems.push(`Instance status: ${result.status}`);
    return { instanceId: id, ok: result.status === 'installed' && problems.length === 0, checkedFiles: result.chapters.length + 2, problems };
  }
}
/* Made by Crumbs + 21kid */
