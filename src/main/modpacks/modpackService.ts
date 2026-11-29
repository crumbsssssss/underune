/**
 * Modpacks: many mods installed together, in order, as one unit.
 *
 * A modpack is a manifest (underune-modpack.json) listing mod references:
 *   - published mods on GameBanana / Game Jolt / an Underune community server
 *     (downloaded and checksum-verified at install time), or
 *   - "embedded" mods shipped inside a .underunepack file.
 *
 * Installing is all-or-nothing:
 *   - into a NEW instance (default): if anything required fails, the new
 *     instance is deleted again;
 *   - into an EXISTING instance: a restore point is taken first and restored
 *     on failure.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import yazl from 'yazl';
import { GAMES, isGameId, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import { normalizeArchivePath } from '@shared/fileRules';
import type { InstalledModpack, ModpackDetails, ModpackInstallTarget, ModpackListing, ModpackManifest, ModpackModRef } from '@shared/types';
import type { Database } from '../db/database';
import { fromJson, toJson } from '../db/database';
import type { AppPaths } from '../core/paths';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { NotificationService } from '../core/notifications';
import type { TaskReporter } from '../core/tasks';
import type { SettingsService } from '../settings/settingsService';
import type { InstanceManager } from '../instances/instanceManager';
import type { ModService } from '../mods/modService';
import type { BackupService } from '../backups/backupService';
import type { CommunityService } from '../community/communityService';
import { ensureDir, hashFile, newId, nowIso, pathExists, readJsonFile, removeTree, writeFileAtomic } from '../core/fsx';
import { openArchive } from '../mods/archive';

interface LibraryEntry {
  id: string;
  manifest: ModpackManifest;
  importedAt: string;
  dir: string;
}

export function validateModpackManifest(raw: unknown): ModpackManifest {
  const m = raw as Partial<ModpackManifest>;
  if (!m || m.format !== 1 || typeof m.name !== 'string' || !isGameId(m.gameId) || !Array.isArray(m.mods)) {
    throw new UnderuneError('UNSUPPORTED_FORMAT', 'This is not a valid Underune modpack (underune-modpack.json is missing or broken).');
  }
  if (m.mods.length === 0 || m.mods.length > 100) throw new UnderuneError('UNSUPPORTED_FORMAT', 'A modpack must list between 1 and 100 mods.');
  const mods: ModpackModRef[] = m.mods.map((r) => {
    const ref = r as ModpackModRef & Record<string, unknown>;
    if (ref.source === 'embedded') {
      const p = normalizeArchivePath(String(ref.path ?? ''));
      if (!p.ok || !/^[0-9a-f]{64}$/.test(String(ref.sha256))) throw new UnderuneError('UNSUPPORTED_FORMAT', 'The modpack contains an invalid embedded mod reference.');
      return { source: 'embedded', path: p.path, name: String(ref.name ?? p.path).slice(0, 120), sha256: String(ref.sha256), optional: !!ref.optional };
    }
    if (ref.source === 'gamebanana' || ref.source === 'gamejolt' || ref.source === 'underune') {
      if (typeof ref.modId !== 'string' || typeof ref.fileId !== 'string') throw new UnderuneError('UNSUPPORTED_FORMAT', 'The modpack contains an invalid mod reference.');
      return { source: ref.source, modId: ref.modId, fileId: ref.fileId, name: String(ref.name ?? ref.modId).slice(0, 120), optional: !!ref.optional } as ModpackModRef;
    }
    throw new UnderuneError('UNSUPPORTED_FORMAT', `Unknown mod source "${String((r as { source?: unknown }).source)}" in the modpack.`);
  });
  const chapter = m.chapter === null || m.chapter === undefined ? null : Number(m.chapter);
  return {
    format: 1,
    name: m.name.slice(0, 80),
    version: String(m.version ?? '1.0').slice(0, 32),
    gameId: m.gameId,
    chapter: Number.isInteger(chapter) ? chapter : null,
    description: String(m.description ?? '').slice(0, 20000),
    author: String(m.author ?? '').slice(0, 80),
    mods,
    choices: m.choices && typeof m.choices === 'object' ? m.choices : undefined,
    changelog: typeof m.changelog === 'string' ? m.changelog.slice(0, 5000) : undefined
  };
}

export class ModpackService {
  constructor(
    private readonly db: Database,
    private readonly paths: AppPaths,
    private readonly instances: InstanceManager,
    private readonly mods: ModService,
    private readonly backups: BackupService,
    private readonly community: CommunityService,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly notifications: NotificationService,
    private readonly tasks: TaskReporter
  ) {}

  private get libraryDir(): string {
    return join(this.paths.root, 'modpacks');
  }

  // ------------------------------------------------------------- local library

  private async library(): Promise<LibraryEntry[]> {
    await ensureDir(this.libraryDir);
    const out: LibraryEntry[] = [];
    for (const id of await readdir(this.libraryDir)) {
      const meta = await readJsonFile<{ importedAt: string }>(join(this.libraryDir, id, 'library.json'));
      const raw = await readJsonFile<unknown>(join(this.libraryDir, id, 'underune-modpack.json'));
      if (!meta || !raw) continue;
      try {
        out.push({ id, manifest: validateModpackManifest(raw), importedAt: meta.importedAt, dir: join(this.libraryDir, id) });
      } catch {
        /* skip broken entries */
      }
    }
    return out;
  }

  private toListing(e: LibraryEntry): ModpackListing {
    return {
      source: 'local',
      id: e.id,
      name: e.manifest.name,
      summary: e.manifest.description.split('\n')[0].slice(0, 200),
      author: { id: null, name: e.manifest.author || 'Unknown', url: null, avatarUrl: null },
      gameId: e.manifest.gameId,
      version: e.manifest.version,
      modCount: e.manifest.mods.length,
      thumbnailUrl: null,
      createdAt: e.importedAt,
      updatedAt: e.importedAt,
      downloads: null,
      category: null
    };
  }

  /** Imports a .underunepack (zip with underune-modpack.json + mods/*). */
  async importFile(filePath: string): Promise<ModpackDetails> {
    const archive = await openArchive(filePath);
    try {
      const manifestEntry = archive.entries.find((e) => e.path.toLowerCase() === 'underune-modpack.json');
      if (!manifestEntry) throw new UnderuneError('UNSUPPORTED_FORMAT', 'This file is not an Underune modpack (underune-modpack.json is missing).');
      const id = newId();
      const dir = join(this.libraryDir, id);
      const embedded: string[] = [];
      const extractedManifest = await archive.extract([manifestEntry.path], dir);
      const manifest = validateModpackManifest(JSON.parse(await readFile(extractedManifest.get(manifestEntry.path)!, 'utf8')));
      for (const ref of manifest.mods) {
        if (ref.source !== 'embedded') continue;
        if (!archive.entries.some((e) => e.path === ref.path)) throw new UnderuneError('UNSUPPORTED_FORMAT', `The modpack is missing its embedded mod "${ref.path}".`);
        embedded.push(ref.path);
      }
      const files = await archive.extract(embedded, dir);
      for (const ref of manifest.mods) {
        if (ref.source !== 'embedded') continue;
        if ((await hashFile(files.get(ref.path)!)) !== ref.sha256) {
          await removeTree(dir);
          throw new UnderuneError('CHECKSUM_MISMATCH', `The embedded mod "${ref.name}" is corrupted (checksum mismatch).`);
        }
      }
      await writeFileAtomic(join(dir, 'library.json'), JSON.stringify({ importedAt: nowIso(), fileName: archive.fileName }));
      this.log.info('Modpack imported', { name: manifest.name, mods: manifest.mods.length });
      return this.details('local', id);
    } finally {
      await archive.close();
    }
  }

  async browse(q: { gameId?: GameId; search?: string; sort?: string }): Promise<{ items: ModpackListing[]; notice: string | null }> {
    const local = (await this.library())
      .filter((e) => (!q.gameId || e.manifest.gameId === q.gameId) && (!q.search || e.manifest.name.toLowerCase().includes(q.search.toLowerCase())))
      .map((e) => this.toListing(e));
    let remote: ModpackListing[] = [];
    let notice: string | null = null;
    if (this.community.baseUrl()) {
      try {
        remote = await this.community.modpacks(q);
      } catch (err) {
        notice = `Community modpacks could not be loaded: ${(err as Error).message}`;
      }
    } else {
      notice = 'Connect to an Underune community server (Settings → Community) to browse published modpacks. You can always import .underunepack files.';
    }
    let items = [...remote, ...local];
    if (q.sort === 'name') items = items.sort((a, b) => a.name.localeCompare(b.name));
    else if (q.sort === 'newest') items = items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
    else if (q.sort === 'mods') items = items.sort((a, b) => b.modCount - a.modCount);
    return { items, notice };
  }

  async details(source: 'underune' | 'local', id: string): Promise<ModpackDetails> {
    if (source === 'underune') return this.community.modpack(id);
    const e = (await this.library()).find((x) => x.id === id);
    if (!e) throw new UnderuneError('NOT_FOUND', 'That modpack is no longer in your library.');
    return { ...this.toListing(e), description: e.manifest.description, manifest: e.manifest, images: [], changelog: e.manifest.changelog ? [{ version: e.manifest.version, date: e.importedAt, text: e.manifest.changelog }] : [] };
  }

  // ------------------------------------------------------------- install

  installed(): InstalledModpack[] {
    return this.db
      .all<{ id: string; instance_id: string; source: 'underune' | 'local'; source_id: string; name: string; version: string; installed_at: string; manifest_json: string }>('SELECT * FROM installed_modpacks ORDER BY installed_at DESC')
      .map((r) => ({
        id: r.id,
        instanceId: r.instance_id,
        instanceName: this.db.get<{ name: string }>('SELECT name FROM instances WHERE id = ?', r.instance_id)?.name ?? '?',
        source: r.source,
        sourceId: r.source_id,
        name: r.name,
        version: r.version,
        installedAt: r.installed_at,
        modIds: this.db.all<{ id: string }>('SELECT id FROM installed_mods WHERE modpack_install_id = ?', r.id).map((m) => m.id),
        manifest: fromJson(r.manifest_json, null as unknown as ModpackManifest)
      }));
  }

  async install(source: 'underune' | 'local', id: string, target: ModpackInstallTarget): Promise<InstalledModpack> {
    const details = await this.details(source, id);
    const manifest = details.manifest;
    const libDir = source === 'local' ? join(this.libraryDir, id) : null;
    const task = this.tasks.start(`Installing modpack "${manifest.name}"`, `${manifest.mods.length} mods`);
    let instanceId: string;
    let createdNew = false;
    let restorePointId: string | null = null;
    try {
      if (target.kind === 'new-instance') {
        const inst = await this.instances.create({
          name: (target.instanceName ?? manifest.name).slice(0, 60),
          gameId: manifest.gameId,
          saveMode: 'isolated',
          selectedChapter: manifest.chapter
        });
        instanceId = inst.id;
        createdNew = true;
      } else {
        if (!target.instanceId) throw new UnderuneError('INVALID_INPUT', 'Choose an instance.');
        const inst = this.instances.get(target.instanceId);
        if (inst.gameId !== manifest.gameId) throw new UnderuneError('INCOMPATIBLE', `This modpack is for ${GAMES[manifest.gameId].title}, not ${GAMES[inst.gameId].title}.`);
        instanceId = inst.id;
        if (this.settings.get().backups.restorePointBeforeModpack) {
          restorePointId = (await this.backups.createRestorePoint(instanceId, `Before modpack "${manifest.name}"`)).id;
        }
      }
    } catch (err) {
      task.fail((err as Error).message);
      throw err;
    }

    const installId = newId();
    const skipped: string[] = [];
    try {
      for (let i = 0; i < manifest.mods.length; i++) {
        const ref = manifest.mods[i];
        task.update(i / manifest.mods.length, `${i + 1}/${manifest.mods.length}: ${ref.name}`);
        try {
          const plan =
            ref.source === 'embedded'
              ? await this.mods.prepareFromFile(instanceId, join(libDir!, ...ref.path.split('/')), {
                  source: 'local', sourceModId: `modpack:${manifest.name}:${ref.name}`, sourceFileId: null, name: ref.name, version: manifest.version, author: manifest.author || null, pageUrl: null, thumbnailUrl: null, remoteUpdatedAt: null
                }, { modpackInstallId: installId })
              : await this.mods.prepareRemote({ source: ref.source, modId: ref.modId, fileId: ref.fileId, instanceId, gameId: manifest.gameId }, { modpackInstallId: installId });
          if (!plan.canInstall) throw new UnderuneError('INCOMPATIBLE', plan.errors[0] ?? `${ref.name} cannot be installed.`);
          await this.mods.confirm(plan.planId, manifest.choices?.[String(i)] ?? {});
        } catch (err) {
          if (ref.optional) {
            skipped.push(`${ref.name}: ${(err as Error).message}`);
            continue;
          }
          throw new UnderuneError('INCOMPATIBLE', `"${ref.name}" could not be installed, so the modpack was not installed: ${(err as Error).message}`);
        }
      }
      this.db.run(
        'INSERT INTO installed_modpacks (id, instance_id, source, source_id, name, version, installed_at, manifest_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        installId, instanceId, source, id, manifest.name, manifest.version, nowIso(), toJson(manifest)
      );
      this.instances.setModpack(instanceId, { id: installId, name: manifest.name, version: manifest.version, source });
      task.done(skipped.length ? `${skipped.length} optional mod(s) skipped` : 'All mods installed');
      this.notifications.add('success', `Modpack "${manifest.name}" installed`, skipped.length ? `Skipped optional mods: ${skipped.join('; ')}` : `All ${manifest.mods.length} mods were installed.`);
      this.events.emit('instances.changed', this.instances.list());
      return this.installed().find((p) => p.id === installId)!;
    } catch (err) {
      task.fail((err as Error).message);
      this.log.error('Modpack installation failed; rolling back', { name: manifest.name, error: String(err) });
      if (createdNew) await this.instances.delete(instanceId).catch(() => undefined);
      else if (restorePointId) await this.backups.restore(restorePointId).catch(() => undefined);
      else for (const m of this.mods.installed({ instanceId }).filter((x) => x.modpackInstallId === installId)) await this.mods.uninstall(m.id).catch(() => undefined);
      throw err instanceof UnderuneError ? err : new UnderuneError('INTERNAL', (err as Error).message);
    }
  }

  async remove(installedId: string): Promise<void> {
    const pack = this.installed().find((p) => p.id === installedId);
    if (!pack) throw new UnderuneError('NOT_FOUND', 'That modpack is not installed.');
    for (const modId of pack.modIds) await this.mods.uninstall(modId);
    this.db.run('DELETE FROM installed_modpacks WHERE id = ?', installedId);
    this.instances.setModpack(pack.instanceId, null);
    this.events.emit('instances.changed', this.instances.list());
  }

  async update(installedId: string): Promise<InstalledModpack> {
    const pack = this.installed().find((p) => p.id === installedId);
    if (!pack) throw new UnderuneError('NOT_FOUND', 'That modpack is not installed.');
    const latest = await this.details(pack.source, pack.sourceId);
    if (latest.manifest.version === pack.version) throw new UnderuneError('CONFLICT', `"${pack.name}" is already up to date (version ${pack.version}).`);
    const point = await this.backups.createRestorePoint(pack.instanceId, `Before updating "${pack.name}"`);
    try {
      await this.remove(installedId);
      return await this.install(pack.source, pack.sourceId, { kind: 'existing-instance', instanceId: pack.instanceId });
    } catch (err) {
      await this.backups.restore(point.id).catch(() => undefined);
      throw err;
    }
  }

  // ------------------------------------------------------------- export

  /** Writes a .underunepack recreating an instance's mod setup. */
  async exportInstance(instanceId: string, meta: { name: string; version: string; description: string; author: string }, outPath: string): Promise<string> {
    const instance = this.instances.get(instanceId);
    const installed = this.mods.installed({ instanceId }).filter((m) => m.enabled).sort((a, b) => a.loadOrder - b.loadOrder);
    if (installed.length === 0) throw new UnderuneError('INVALID_INPUT', 'This instance has no enabled mods to export.');
    const work = join(this.paths.temp, `export-${newId()}`);
    await mkdir(join(work, 'mods'), { recursive: true });
    const refs: ModpackModRef[] = [];
    try {
      for (let i = 0; i < installed.length; i++) {
        const m = installed[i];
        if (m.source !== 'local' && m.sourceFileId) {
          refs.push({ source: m.source as 'gamebanana', modId: m.sourceModId, fileId: m.sourceFileId, name: m.name });
          continue;
        }
        // Local mods are re-packaged with an exact underune-mod.json.
        const zipRel = `mods/${String(i + 1).padStart(2, '0')}-${m.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40)}.zip`;
        const zip = new yazl.ZipFile();
        const files = m.files.map((f, n) => {
          const ext = f.kind === 'patch' ? '.xdelta' : (f.targetPath.match(/\.[^./]+$/)?.[0] ?? '');
          const src = `files/${n}${ext}`;
          zip.addFile(this.mods.store.objectPath(f.payloadSha256), src);
          return { source: src, target: f.targetPath, type: f.kind };
        });
        zip.addBuffer(Buffer.from(JSON.stringify({ format: 1, name: m.name, game: instance.gameId, files }, null, 2)), 'underune-mod.json');
        zip.end();
        const zipPath = join(work, ...zipRel.split('/'));
        await new Promise<void>((res, rej) => zip.outputStream.pipe(createWriteStream(zipPath)).on('close', () => res()).on('error', rej));
        refs.push({ source: 'embedded', path: zipRel, name: m.name, sha256: await hashFile(zipPath) });
      }
      const manifest: ModpackManifest = {
        format: 1,
        name: meta.name.trim().slice(0, 80) || instance.name,
        version: meta.version.trim().slice(0, 32) || '1.0',
        gameId: instance.gameId,
        chapter: instance.selectedChapter,
        description: meta.description.slice(0, 20000),
        author: meta.author.slice(0, 80),
        mods: refs
      };
      const pack = new yazl.ZipFile();
      pack.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), 'underune-modpack.json');
      for (const r of refs) if (r.source === 'embedded') pack.addFile(join(work, ...r.path.split('/')), r.path);
      pack.end();
      await new Promise<void>((res, rej) => pack.outputStream.pipe(createWriteStream(outPath)).on('close', () => res()).on('error', rej));
      this.log.info('Modpack exported', { instance: instance.name, mods: refs.length, outPath });
      return outPath;
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  async removeFromLibrary(id: string): Promise<void> {
    const dir = join(this.libraryDir, id);
    if (await pathExists(dir)) await removeTree(dir);
  }
}
/* Made by Crumbs + 21kid */
