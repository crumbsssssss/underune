/**
 * ModService - everything about installing and managing mods in instances.
 *
 * One-click install = prepare() + confirm():
 *   prepare  1. download (verified checksum) or open a local file
 *            2. open the archive safely and plan the install (analyzer)
 *            3. find each patch's target by checksum against the ORIGINAL files
 *            4. report conflicts with installed mods, warnings and questions
 *   confirm  5. store payloads (content addressed), back up originals
 *            6. rebuild affected files: originals + enabled mods in load order
 *            7. record the mod + history; on any failure nothing is changed
 *
 * The UI auto-confirms when the plan needs no answers, so for most mods the
 * user really does only click "Install" once.
 */
import { open as openFile, readFile, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { GAMES, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import { extensionOf, PATCH_EXTENSIONS } from '@shared/fileRules';
import type {
  InstallPlan, InstalledMod, ModConflict, ModFileRecord, ModHistoryEntry, ModSourceId, ModUpdateInfo, PlanOperation, Instance, RemoteModDetails
} from '@shared/types';
import type { Database } from '../db/database';
import { fromJson, toJson } from '../db/database';
import type { AppPaths } from '../core/paths';
import { instanceBackupDir, instanceDir } from '../core/paths';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { NotificationService } from '../core/notifications';
import type { TaskReporter } from '../core/tasks';
import type { SettingsService } from '../settings/settingsService';
import type { GameService } from '../games/gameService';
import type { InstanceManager } from '../instances/instanceManager';
import type { DownloadManager } from '../downloads/downloadManager';
import type { SourceRegistry } from '../sources/registry';
import { ensureDir, hashFile, newId, nowIso, removeTree, walkFiles } from '../core/fsx';
import { openArchive, type OpenedArchive } from './archive';
import { analyzeEntries, type DraftPlan } from './analyzer';
import { ModStore, OriginalsStore } from './storage';
import { clearJournal, rebuildPaths, recoverJournal, type ApplyContext, type ModLayer } from './applier';
import { probePatchSource, inspectVcdiff } from './vcdiff';

export interface ModMeta {
  source: ModSourceId;
  sourceModId: string;
  sourceFileId: string | null;
  name: string;
  version: string | null;
  author: string | null;
  pageUrl: string | null;
  thumbnailUrl: string | null;
  remoteUpdatedAt: string | null;
  compatibleVersions?: string[];
  sourceScan?: string | null;
}

interface PlanContext {
  plan: InstallPlan;
  draft: DraftPlan;
  archivePath: string;
  archive: OpenedArchive | null;
  barePatch: boolean;
  meta: ModMeta;
  instanceId: string;
  replaceModId: string | null;
  patchTargets: Map<number, string>;
  patchChoices: Map<string, { opIndex: number; options: string[] }>;
  workDir: string;
  createdAt: number;
  modpackInstallId: string | null;
}

interface ModRow {
  id: string;
  instance_id: string;
  game_id: GameId;
  source: ModSourceId;
  source_mod_id: string;
  source_file_id: string | null;
  name: string;
  version: string | null;
  author: string | null;
  enabled: number;
  load_order: number;
  installed_at: string;
  updated_at: string;
  page_url: string | null;
  thumbnail_url: string | null;
  archive_name: string;
  archive_sha256: string;
  remote_updated_at: string | null;
  files_json: string;
  warnings_json: string;
  modpack_install_id: string | null;
}

const toMod = (r: ModRow): InstalledMod => ({
  id: r.id,
  instanceId: r.instance_id,
  gameId: r.game_id,
  source: r.source,
  sourceModId: r.source_mod_id,
  sourceFileId: r.source_file_id,
  name: r.name,
  version: r.version,
  author: r.author,
  enabled: r.enabled === 1,
  loadOrder: r.load_order,
  installedAt: r.installed_at,
  updatedAt: r.updated_at,
  pageUrl: r.page_url,
  thumbnailUrl: r.thumbnail_url,
  archiveName: r.archive_name,
  archiveSha256: r.archive_sha256,
  remoteUpdatedAt: r.remote_updated_at,
  files: fromJson<ModFileRecord[]>(r.files_json, []),
  warnings: fromJson<string[]>(r.warnings_json, []),
  modpackInstallId: r.modpack_install_id
});

const PLAN_TTL_MS = 30 * 60 * 1000;

export class ModService {
  private plans = new Map<string, PlanContext>();

  constructor(
    private readonly db: Database,
    private readonly paths: AppPaths,
    private readonly instances: InstanceManager,
    private readonly games: GameService,
    readonly store: ModStore,
    private readonly downloads: DownloadManager,
    private readonly sources: SourceRegistry,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly notifications: NotificationService,
    private readonly tasks: TaskReporter
  ) {}

  // ---------------------------------------------------------------- helpers

  private ctxFor(instance: Instance, onProgress?: ApplyContext['onProgress']): ApplyContext {
    return {
      gameDir: instance.gamePath,
      instanceDir: instanceDir(this.paths, instance.id),
      store: this.store,
      originals: new OriginalsStore(instanceBackupDir(this.paths, instance.id), instance.gamePath),
      xdelta3Path: this.settings.get().mods.xdelta3Path,
      onProgress
    };
  }

  installed(filter: { instanceId?: string; gameId?: GameId } = {}): InstalledMod[] {
    const where: string[] = [];
    const params: string[] = [];
    if (filter.instanceId) {
      where.push('instance_id = ?');
      params.push(filter.instanceId);
    }
    if (filter.gameId) {
      where.push('game_id = ?');
      params.push(filter.gameId);
    }
    return this.db
      .all<ModRow>(`SELECT * FROM installed_mods ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY instance_id, load_order`, ...params)
      .map(toMod);
  }

  get(id: string): InstalledMod {
    const r = this.db.get<ModRow>('SELECT * FROM installed_mods WHERE id = ?', id);
    if (!r) throw new UnderuneError('NOT_FOUND', 'That mod is no longer installed.');
    return toMod(r);
  }

  private layers(instanceId: string, override?: (mods: InstalledMod[]) => InstalledMod[]): ModLayer[] {
    let mods = this.installed({ instanceId });
    if (override) mods = override(mods);
    return mods
      .sort((a, b) => a.loadOrder - b.loadOrder)
      .map((m) => ({ modId: m.id, modName: m.name, enabled: m.enabled, files: m.files }));
  }

  private history(instanceId: string, modName: string, action: ModHistoryEntry['action'], details: string): void {
    const inst = this.db.get<{ name: string }>('SELECT name FROM instances WHERE id = ?', instanceId);
    this.db.run(
      'INSERT INTO mod_history (instance_id, instance_name, mod_name, action, at, details) VALUES (?, ?, ?, ?, ?, ?)',
      instanceId, inst?.name ?? 'Deleted instance', modName, action, nowIso(), details
    );
  }

  historyList(instanceId?: string): ModHistoryEntry[] {
    return this.db
      .all<{ id: number; instance_id: string; instance_name: string; mod_name: string; action: ModHistoryEntry['action']; at: string; details: string }>(
        `SELECT * FROM mod_history ${instanceId ? 'WHERE instance_id = ?' : ''} ORDER BY id DESC LIMIT 300`,
        ...(instanceId ? [instanceId] : [])
      )
      .map((r) => ({ id: r.id, instanceId: r.instance_id, instanceName: r.instance_name, modName: r.mod_name, action: r.action, at: r.at, details: r.details }));
  }

  private changed(instanceId: string | null): void {
    this.events.emit('mods.changed', { instanceId });
    this.events.emit('instances.changed', this.instances.list());
    this.events.emit('games.changed', this.games.list());
  }

  private requireModdable(instanceId: string): Instance {
    if (instanceId === 'vanilla') {
      throw new UnderuneError('INVALID_INPUT', 'Mods cannot be installed into Vanilla.', {
        hint: 'Vanilla is your original game and is never modified. Create an instance to install mods.'
      });
    }
    const inst = this.instances.get(instanceId);
    if (inst.status === 'creating') throw new UnderuneError('INSTANCE_BUSY', 'This instance is still being created.');
    return inst;
  }

  /** Purges old plans and their temporary files. */
  private async prunePlans(): Promise<void> {
    for (const [id, p] of this.plans) {
      if (Date.now() - p.createdAt > PLAN_TTL_MS) await this.discard(id);
    }
  }

  async discard(planId: string): Promise<void> {
    const p = this.plans.get(planId);
    if (!p) return;
    this.plans.delete(planId);
    await p.archive?.close().catch(() => undefined);
    await removeTree(p.workDir);
  }

  // ---------------------------------------------------------------- prepare

  async prepareRemote(req: { source: ModSourceId; modId: string; fileId: string; instanceId: string; gameId: GameId }, opts: { replaceModId?: string | null; modpackInstallId?: string | null } = {}): Promise<InstallPlan> {
    const instance = this.requireModdable(req.instanceId);
    const provider = this.sources.get(req.source);
    const details = await provider.details(req.modId, instance.gameId);
    const file = details.files.find((f) => f.id === req.fileId) ?? null;
    if (!file) throw new UnderuneError('NOT_FOUND', 'That file is no longer available.');
    const dl = await provider.resolveDownload(req.modId, req.fileId, instance.gameId);
    const task = this.tasks.start(`Downloading ${details.name}`, file.fileName);
    let path: string;
    try {
      path = await this.downloads.downloadAndWait({
        url: dl.url,
        label: `${details.name} · ${file.fileName}`,
        fileName: dl.fileName,
        checksum: dl.checksum,
        source: req.source,
        expectedSize: dl.sizeBytes,
        headers: dl.headers
      });
      task.done('Downloaded and verified');
    } catch (err) {
      task.fail((err as Error).message);
      throw err;
    }
    const meta: ModMeta = {
      source: req.source,
      sourceModId: req.modId,
      sourceFileId: req.fileId,
      name: details.name,
      version: details.version ?? (file.addedAt ? file.addedAt.slice(0, 10) : null),
      author: details.author.name,
      pageUrl: details.pageUrl,
      thumbnailUrl: details.thumbnailUrl,
      remoteUpdatedAt: details.updatedAt,
      compatibleVersions: details.compatibleVersions,
      sourceScan: dl.sourceScan
    };
    const plan = await this.prepareFromFile(req.instanceId, path, meta, opts);
    if (dl.containsExecutable) plan.warnings.push('GameBanana reports that this download contains a program. Underune skips programs and never runs them.');
    if (dl.sourceScan && !/^(ok|clean)$/i.test(dl.sourceScan)) plan.warnings.push(`The source's own file scan reported: "${dl.sourceScan}".`);
    if (!dl.checksum) plan.warnings.push(`${provider.info().name} does not publish checksums, so this download was verified by size and archive checks only.`);
    return plan;
  }

  async prepareFromFile(instanceId: string, filePath: string, meta: ModMeta, opts: { replaceModId?: string | null; modpackInstallId?: string | null } = {}): Promise<InstallPlan> {
    await this.prunePlans();
    const instance = this.requireModdable(instanceId);
    const gameId = instance.gameId;
    const planId = newId();
    const workDir = join(this.paths.temp, `plan-${planId}`);
    await ensureDir(workDir);
    const originals = new OriginalsStore(instanceBackupDir(this.paths, instance.id), instance.gamePath);
    const gameFiles = (await walkFiles(instance.gamePath)).map((f) => f.relative).filter((p) => !/^steam_appid\.txt$/i.test(p));
    const ext = extensionOf(filePath);
    const st = await stat(filePath);
    let archive: OpenedArchive | null = null;
    let draft: DraftPlan;
    let format: string;
    let sha256: string;
    try {
      if (PATCH_EXTENSIONS.has(ext)) {
        sha256 = await hashFile(filePath);
        format = 'xdelta patch';
        draft = analyzeEntries({ entries: [{ path: basename(filePath), size: st.size }], gameId, gameFiles });
      } else {
        archive = await openArchive(filePath);
        sha256 = archive.sha256;
        format = archive.format.toUpperCase();
        const manifestEntry = archive.entries.find((e) => /(^|\/)underune-mod\.json$/i.test(e.path) && e.path.split('/').length <= 2);
        let manifestText: string | null = null;
        if (manifestEntry) {
          const out = await archive.extract([manifestEntry.path], join(workDir, 'manifest'));
          manifestText = await readFile(out.get(manifestEntry.path)!, 'utf8');
        }
        draft = analyzeEntries({ entries: archive.entries, gameId, gameFiles, manifestText, manifestPath: manifestEntry?.path ?? null });
      }
    } catch (err) {
      await archive?.close().catch(() => undefined);
      await removeTree(workDir);
      throw err;
    }

    const ctx: PlanContext = {
      plan: null as unknown as InstallPlan,
      draft,
      archivePath: filePath,
      archive,
      barePatch: PATCH_EXTENSIONS.has(ext),
      meta,
      instanceId,
      replaceModId: opts.replaceModId ?? null,
      patchTargets: new Map(),
      patchChoices: new Map(),
      workDir,
      createdAt: Date.now(),
      modpackInstallId: opts.modpackInstallId ?? null
    };

    // ---- find each patch's target by checksum against the original files ----
    const errors = [...draft.errors];
    const warnings = [...draft.warnings];
    for (let i = 0; i < draft.ops.length; i++) {
      const op = draft.ops[i];
      if (op.kind !== 'patch' || op.target) continue;
      const patchBytes = new Uint8Array(await readFile(await this.extractOne(ctx, op.entry)));
      let info;
      try {
        info = inspectVcdiff(patchBytes);
      } catch (err) {
        errors.push(`${op.entry}: ${(err as Error).message}`);
        continue;
      }
      if (info.secondaryCompressor !== null && !this.settings.get().mods.xdelta3Path) {
        warnings.push(`${op.entry} uses xdelta3 secondary compression. If installing fails, set the path to xdelta3.exe in Settings → Mods.`);
      }
      const matches: string[] = [];
      const unknown: string[] = [];
      for (const candidate of op.candidates) {
        const sourceBytes = await this.readOriginalPrefix(originals, instance.gamePath, candidate, info.firstWindow?.sourceEnd ?? 0);
        if (!sourceBytes) continue;
        const r = await probePatchSource(patchBytes, sourceBytes);
        if (r === 'match') matches.push(candidate);
        else if (r === 'unknown') unknown.push(candidate);
      }
      if (matches.length === 1) {
        ctx.patchTargets.set(i, matches[0]);
      } else if (matches.length > 1 || (matches.length === 0 && unknown.length > 0)) {
        const options = matches.length ? matches : unknown;
        if (options.length === 1) {
          ctx.patchTargets.set(i, options[0]);
          if (!matches.length) warnings.push(`${op.entry} has no checksum, so Underune cannot confirm it fits ${options[0]}.`);
        } else {
          const choiceId = `patch-${i}`;
          ctx.patchChoices.set(choiceId, { opIndex: i, options });
          draft.choices.push({
            id: choiceId,
            question: `Which file is "${op.entry.split('/').pop()}" meant for?`,
            options: options.map((o, n) => ({ id: `p${n}`, label: o })),
            defaultOptionId: 'p0'
          });
        }
      } else {
        errors.push(`"${op.entry.split('/').pop()}" does not match any of your ${GAMES[gameId].title} files. It was probably made for a different game version${GAMES[gameId].hasChapters ? ' or chapter' : ''}.`);
      }
    }

    // ---- assemble the plan the UI shows -------------------------------------
    const lowerGame = new Set(gameFiles.map((p) => p.toLowerCase()));
    const operations: PlanOperation[] = draft.ops.map((op, i) => {
      const target = op.target ?? ctx.patchTargets.get(i) ?? op.candidates[0] ?? '(to be chosen)';
      return {
        kind: op.kind,
        sourceEntry: op.entry,
        targetPath: target,
        replacesExisting: lowerGame.has(target.toLowerCase()),
        sizeBytes: op.size,
        note: op.note
      };
    });
    const conflicts = this.findConflicts(instanceId, operations.map((o) => o.targetPath), ctx.replaceModId);
    if (meta.compatibleVersions?.length) {
      const installed = this.games.getInstallation(gameId).version.displayVersion;
      if (installed && !meta.compatibleVersions.includes(installed)) warnings.push(`This mod is not verified for your installed game version (${installed}).`);
    }
    if (gameId === 'deltarune-demo' && meta.source !== 'local') warnings.push('This instance uses the Deltarune Demo. Make sure the mod supports the demo.');
    const plan: InstallPlan = {
      planId,
      instanceId,
      gameId,
      modName: meta.name,
      source: meta.source,
      operations,
      skipped: draft.skipped,
      choices: draft.choices,
      warnings: [...new Set(warnings)],
      errors,
      conflicts,
      canInstall: errors.length === 0 && operations.length > 0,
      needsUserInput: draft.choices.length > 0 || this.settings.get().mods.confirmBeforeInstall,
      archive: { fileName: basename(filePath), sizeBytes: st.size, sha256, format },
      detectedFormat: draft.detectedFormat || format
    };
    ctx.plan = plan;
    this.plans.set(planId, ctx);
    this.log.info('Install plan prepared', { mod: meta.name, ops: operations.length, choices: plan.choices.length, errors: errors.length });
    return plan;
  }

  private async extractOne(ctx: PlanContext, entry: string): Promise<string> {
    if (ctx.barePatch) return ctx.archivePath;
    const out = await ctx.archive!.extract([entry], join(ctx.workDir, 'files'));
    return out.get(entry)!;
  }

  /** Reads the first `length` bytes of a file's ORIGINAL content (backup if one exists). */
  private async readOriginalPrefix(originals: OriginalsStore, gameDir: string, rel: string, length: number): Promise<Uint8Array | null> {
    const backed = await originals.get(rel);
    const path = backed ? backed.file : join(gameDir, ...rel.split('/'));
    if (!path) return null;
    try {
      const fh = await openFile(path, 'r');
      try {
        const size = (await fh.stat()).size;
        const n = Math.min(size, Math.max(length, 1));
        const buf = Buffer.alloc(n);
        await fh.read(buf, 0, n, 0);
        return length > size ? null : new Uint8Array(buf);
      } finally {
        await fh.close();
      }
    } catch {
      return null;
    }
  }

  private findConflicts(instanceId: string, targets: string[], ignoreModId: string | null): InstallPlan['conflicts'] {
    const wanted = new Set(targets.map((t) => t.toLowerCase()));
    return this.installed({ instanceId })
      .filter((m) => m.id !== ignoreModId && m.enabled)
      .map((m) => ({ modId: m.id, modName: m.name, paths: m.files.filter((f) => wanted.has(f.targetPath.toLowerCase())).map((f) => f.targetPath) }))
      .filter((c) => c.paths.length > 0);
  }

  // ---------------------------------------------------------------- confirm

  async confirm(planId: string, answers: Record<string, string> = {}): Promise<InstalledMod> {
    const ctx = this.plans.get(planId);
    if (!ctx) throw new UnderuneError('NOT_FOUND', 'This install has expired. Please start it again.');
    if (!ctx.plan.canInstall) throw new UnderuneError('INVALID_INPUT', ctx.plan.errors[0] ?? 'This mod cannot be installed.');
    const draft = ctx.draft;
    // Resolve answers (or defaults) into final operations.
    const excluded = new Set<number>();
    const targets = new Map<number, string>();
    draft.ops.forEach((op, i) => {
      if (op.target) targets.set(i, op.target);
      const pt = ctx.patchTargets.get(i);
      if (pt) targets.set(i, pt);
    });
    for (const choice of draft.choices) {
      const answer = answers[choice.id] && choice.options.some((o) => o.id === answers[choice.id]) ? answers[choice.id] : choice.defaultOptionId;
      const patch = ctx.patchChoices.get(choice.id);
      if (patch) {
        targets.set(patch.opIndex, patch.options[Number(answer.slice(1))]);
        continue;
      }
      const mapping = draft.choiceOps[choice.id]?.[answer];
      if (!mapping) continue;
      if (mapping.target) targets.set(mapping.opIndex, mapping.target);
      for (const x of mapping.exclude ?? []) excluded.add(x);
    }
    const finalOps = draft.ops.map((op, i) => ({ op, i })).filter(({ i }) => !excluded.has(i) && targets.has(i));
    if (finalOps.length === 0) throw new UnderuneError('INVALID_INPUT', 'Nothing would be installed with these choices.');

    const instance = this.requireModdable(ctx.instanceId);
    const task = this.tasks.start(`Installing ${ctx.meta.name}`, `into "${instance.name}"`);
    try {
      const result = await this.instances.withLock(instance.id, 'install mods', async () => {
        // 1. payloads into the content-addressed store
        const extracted = ctx.barePatch
          ? new Map([[draft.ops[0].entry, ctx.archivePath]])
          : await ctx.archive!.extract(finalOps.map((f) => f.op.entry), join(ctx.workDir, 'files'));
        const files: ModFileRecord[] = [];
        for (const { op, i } of finalOps) {
          const payload = await this.store.put(extracted.get(op.entry)!);
          files.push({ targetPath: targets.get(i)!, kind: op.kind, payloadSha256: payload, expectedInputSha256: null, outputSha256: null });
        }
        // 2. the new mod list
        const existing = ctx.replaceModId ? this.get(ctx.replaceModId) : null;
        const modId = existing?.id ?? newId();
        const maxOrder = this.db.get<{ m: number | null }>('SELECT MAX(load_order) AS m FROM installed_mods WHERE instance_id = ?', instance.id)?.m ?? -1;
        const loadOrder = existing?.loadOrder ?? maxOrder + 1;
        const newMod: InstalledMod = {
          id: modId,
          instanceId: instance.id,
          gameId: instance.gameId,
          source: ctx.meta.source,
          sourceModId: ctx.meta.sourceModId,
          sourceFileId: ctx.meta.sourceFileId,
          name: ctx.meta.name.slice(0, 200),
          version: ctx.meta.version,
          author: ctx.meta.author,
          enabled: true,
          loadOrder,
          installedAt: existing?.installedAt ?? nowIso(),
          updatedAt: nowIso(),
          pageUrl: ctx.meta.pageUrl,
          thumbnailUrl: ctx.meta.thumbnailUrl,
          archiveName: ctx.plan.archive.fileName,
          archiveSha256: ctx.plan.archive.sha256,
          remoteUpdatedAt: ctx.meta.remoteUpdatedAt,
          files,
          warnings: ctx.plan.warnings,
          modpackInstallId: ctx.modpackInstallId
        };
        const layers = this.layers(instance.id, (mods) => [...mods.filter((m) => m.id !== modId), newMod]);
        const touched = [...new Set([...files.map((f) => f.targetPath), ...(existing?.files.map((f) => f.targetPath) ?? [])])];
        // 3. back up originals, then rebuild every touched file
        const actx = this.ctxFor(instance, (done, total) => task.update(done / total, 'Applying files'));
        for (const p of touched) await actx.originals.ensure(p);
        let hashes;
        try {
          hashes = await rebuildPaths(actx, layers, touched);
        } catch (err) {
          // Undo any partial commit by rebuilding from the unchanged mod list.
          await rebuildPaths(actx, this.layers(instance.id), touched).catch(() => undefined);
          await clearJournal(actx);
          throw err;
        }
        for (const f of newMod.files) {
          const h = hashes[modId]?.[f.targetPath.toLowerCase()];
          if (h) {
            f.expectedInputSha256 = h.input;
            f.outputSha256 = h.output;
          }
        }
        // 4. record it
        this.db.transaction(() => {
          this.db.run('DELETE FROM installed_mods WHERE id = ?', modId);
          this.insertRow(newMod);
        });
        await clearJournal(actx);
        this.history(instance.id, newMod.name, existing ? 'update' : 'install', `${files.length} file(s) from ${newMod.archiveName}`);
        await this.instances.refreshSize(instance.id);
        return newMod;
      });
      task.done(`${result.files.length} file(s) installed`);
      this.notifications.add('success', `${result.name} installed`, `Installed into "${instance.name}".`);
      this.log.info('Mod installed', { mod: result.name, instance: instance.name, files: result.files.length });
      return result;
    } catch (err) {
      task.fail((err as Error).message);
      this.log.error('Mod installation failed', { mod: ctx.meta.name, error: String(err) });
      if (err instanceof UnderuneError && (err.code === 'PATCH_MISMATCH' || err.code === 'IO')) {
        throw new UnderuneError(err.code, `The installation could not be completed. Your previous files have been preserved. ${err.message}`, { hint: err.hint });
      }
      throw err;
    } finally {
      await this.discard(planId);
      this.changed(ctx.instanceId);
    }
  }

  private insertRow(m: InstalledMod): void {
    this.db.run(
      `INSERT INTO installed_mods (id, instance_id, game_id, source, source_mod_id, source_file_id, name, version, author, enabled, load_order,
         installed_at, updated_at, page_url, thumbnail_url, archive_name, archive_sha256, remote_updated_at, files_json, warnings_json, modpack_install_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id, m.instanceId, m.gameId, m.source, m.sourceModId, m.sourceFileId, m.name, m.version, m.author, m.enabled ? 1 : 0, m.loadOrder,
      m.installedAt, m.updatedAt, m.pageUrl, m.thumbnailUrl, m.archiveName, m.archiveSha256, m.remoteUpdatedAt, toJson(m.files), toJson(m.warnings), m.modpackInstallId
    );
  }

  // ---------------------------------------------------------------- manage

  /** Applies a changed mod list to the files it touches, then saves it. */
  private async applyChange(instanceId: string, action: string, touchedFrom: InstalledMod[], next: (mods: InstalledMod[]) => InstalledMod[], save: () => void): Promise<void> {
    const instance = this.requireModdable(instanceId);
    await this.instances.withLock(instanceId, action, async () => {
      const actx = this.ctxFor(instance);
      const touched = [...new Set(touchedFrom.flatMap((m) => m.files.map((f) => f.targetPath)))];
      for (const p of touched) await actx.originals.ensure(p);
      try {
        await rebuildPaths(actx, this.layers(instanceId, next), touched);
      } catch (err) {
        await rebuildPaths(actx, this.layers(instanceId), touched).catch(() => undefined);
        await clearJournal(actx);
        throw err;
      }
      this.db.transaction(save);
      await clearJournal(actx);
      await this.instances.refreshSize(instanceId);
    });
    this.changed(instanceId);
  }

  async setEnabled(id: string, enabled: boolean): Promise<InstalledMod> {
    const mod = this.get(id);
    if (mod.enabled === enabled) return mod;
    await this.applyChange(
      mod.instanceId,
      enabled ? 'enable mods' : 'disable mods',
      [mod],
      (mods) => mods.map((m) => (m.id === id ? { ...m, enabled } : m)),
      () => this.db.run('UPDATE installed_mods SET enabled = ?, updated_at = ? WHERE id = ?', enabled ? 1 : 0, nowIso(), id)
    );
    this.history(mod.instanceId, mod.name, enabled ? 'enable' : 'disable', '');
    return this.get(id);
  }

  async uninstall(id: string): Promise<void> {
    const mod = this.get(id);
    await this.applyChange(
      mod.instanceId,
      'uninstall mods',
      [mod],
      (mods) => mods.filter((m) => m.id !== id),
      () => this.db.run('DELETE FROM installed_mods WHERE id = ?', id)
    );
    this.history(mod.instanceId, mod.name, 'uninstall', `${mod.files.length} file(s) restored`);
    this.notifications.add('info', `${mod.name} uninstalled`, 'The original files were restored.');
    await this.collectGarbage();
  }

  async reorder(instanceId: string, orderedIds: string[]): Promise<InstalledMod[]> {
    const mods = this.installed({ instanceId });
    if (orderedIds.length !== mods.length || !mods.every((m) => orderedIds.includes(m.id))) {
      throw new UnderuneError('INVALID_INPUT', 'The new order must contain every mod of the instance exactly once.');
    }
    const order = new Map(orderedIds.map((id, i) => [id, i]));
    await this.applyChange(
      instanceId,
      'change the load order',
      mods,
      (list) => list.map((m) => ({ ...m, loadOrder: order.get(m.id)! })),
      () => {
        for (const [id, i] of order) this.db.run('UPDATE installed_mods SET load_order = ? WHERE id = ?', i, id);
      }
    );
    this.history(instanceId, `${mods.length} mods`, 'reorder', orderedIds.map((id) => mods.find((m) => m.id === id)!.name).join(' → '));
    return this.installed({ instanceId });
  }

  async reinstall(id: string): Promise<InstalledMod> {
    const mod = this.get(id);
    for (const f of mod.files) {
      if (!(await this.store.verify(f.payloadSha256))) {
        throw new UnderuneError('IO', `A stored file of ${mod.name} is missing or damaged. Install the mod again from its source.`);
      }
    }
    await this.applyChange(mod.instanceId, 'reinstall mods', [mod], (m) => m, () => this.db.run('UPDATE installed_mods SET updated_at = ? WHERE id = ?', nowIso(), id));
    this.history(mod.instanceId, mod.name, 'reinstall', 'Files re-applied from the local store');
    return this.get(id);
  }

  /** Disables every mod: the instance's files become the originals again. */
  async restoreOriginalFiles(instanceId: string): Promise<void> {
    const mods = this.installed({ instanceId });
    await this.applyChange(
      instanceId,
      'restore original files',
      mods,
      (list) => list.map((m) => ({ ...m, enabled: false })),
      () => this.db.run('UPDATE installed_mods SET enabled = 0 WHERE instance_id = ?', instanceId)
    );
    const instance = this.instances.get(instanceId);
    const originals = new OriginalsStore(instanceBackupDir(this.paths, instanceId), instance.gamePath);
    const damaged = await originals.verifyAll();
    if (damaged.length) throw new UnderuneError('IO', `Some original backups are damaged: ${damaged.join(', ')}`, { hint: 'Delete and recreate the instance to get fresh copies from your installation.' });
    this.history(instanceId, `${mods.length} mods`, 'restore', 'All mods disabled; original files restored');
  }

  /**
   * Makes the instance's mod list (and therefore its files) equal to a saved
   * snapshot - used by restore points. Stored payloads are kept alive by the
   * snapshot, so this never needs to download anything.
   */
  async applySnapshot(instanceId: string, snapshot: InstalledMod[]): Promise<void> {
    const current = this.installed({ instanceId });
    for (const m of snapshot) {
      for (const f of m.files) {
        if (!(await this.store.has(f.payloadSha256))) throw new UnderuneError('IO', `A stored file of ${m.name} is missing, so this restore point cannot be applied.`);
      }
    }
    await this.applyChange(instanceId, 'restore a restore point', [...current, ...snapshot], () => snapshot.map((m) => ({ ...m, instanceId })), () => {
      this.db.run('DELETE FROM installed_mods WHERE instance_id = ?', instanceId);
      for (const m of snapshot) this.insertRow({ ...m, instanceId });
    });
  }

  /** Uninstalls every mod of an instance. */
  async resetToVanilla(instanceId: string): Promise<void> {
    const mods = this.installed({ instanceId });
    await this.applyChange(instanceId, 'reset the instance', mods, () => [], () => this.db.run('DELETE FROM installed_mods WHERE instance_id = ?', instanceId));
    this.history(instanceId, `${mods.length} mods`, 'uninstall', 'Instance reset to its original files');
    await this.collectGarbage();
  }

  conflicts(instanceId: string): ModConflict[] {
    const mods = this.installed({ instanceId }).filter((m) => m.enabled).sort((a, b) => a.loadOrder - b.loadOrder);
    const byPath = new Map<string, { path: string; mods: { id: string; name: string; kind: ModFileRecord['kind'] }[] }>();
    for (const m of mods) {
      for (const f of m.files) {
        const key = f.targetPath.toLowerCase();
        const entry = byPath.get(key) ?? { path: f.targetPath, mods: [] };
        entry.mods.push({ id: m.id, name: m.name, kind: f.kind });
        byPath.set(key, entry);
      }
    }
    const out: ModConflict[] = [];
    for (const e of byPath.values()) {
      if (e.mods.length < 2) continue;
      const lastPatchAfterOther = e.mods.slice(1).some((m) => m.kind === 'patch');
      out.push({
        instanceId,
        path: e.path,
        mods: e.mods,
        severity: lastPatchAfterOther ? 'error' : 'warning',
        message: lastPatchAfterOther
          ? `${e.mods.map((m) => m.name).join(' and ')} both change ${e.path}. A patch only works on the file it was made for, so this combination may fail.`
          : `${e.mods.map((m) => m.name).join(' and ')} both replace ${e.path}. "${e.mods[e.mods.length - 1].name}" wins because it is lower in the load order.`
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- updates

  async checkUpdates(instanceId?: string): Promise<ModUpdateInfo[]> {
    const mods = this.installed(instanceId ? { instanceId } : {}).filter((m) => m.source !== 'local');
    const out: ModUpdateInfo[] = [];
    const seen = new Map<string, RemoteModDetails | Error>();
    for (const m of mods) {
      const key = `${m.source}:${m.sourceModId}`;
      if (!seen.has(key)) {
        try {
          seen.set(key, await this.sources.get(m.source).details(m.sourceModId, m.gameId));
        } catch (err) {
          seen.set(key, err as Error);
        }
      }
      const d = seen.get(key)!;
      if (d instanceof Error) {
        out.push({ installedModId: m.id, name: m.name, currentVersion: m.version, latestVersion: null, latestUpdatedAt: null, hasUpdate: false, reason: `Could not check: ${d.message}` });
        continue;
      }
      const newest = [...d.files].sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? ''))[0];
      const fileChanged = !!newest && newest.id !== m.sourceFileId && (newest.addedAt ?? '') > m.installedAt.slice(0, 19);
      const versionChanged = !!d.version && !!m.version && d.version !== m.version;
      out.push({
        installedModId: m.id,
        name: m.name,
        currentVersion: m.version,
        latestVersion: d.version,
        latestUpdatedAt: d.updatedAt,
        hasUpdate: fileChanged || versionChanged,
        reason: fileChanged ? `New file: ${newest!.fileName}` : versionChanged ? `New version ${d.version}` : 'Up to date'
      });
    }
    return out;
  }

  async prepareUpdate(id: string): Promise<InstallPlan> {
    const mod = this.get(id);
    if (mod.source === 'local') throw new UnderuneError('INVALID_INPUT', 'Mods installed from a file cannot be updated automatically.');
    const d = await this.sources.get(mod.source).details(mod.sourceModId, mod.gameId);
    const newest = [...d.files].sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? ''))[0];
    if (!newest) throw new UnderuneError('NOT_FOUND', 'The source has no files for this mod any more.');
    return this.prepareRemote({ source: mod.source, modId: mod.sourceModId, fileId: newest.id, instanceId: mod.instanceId, gameId: mod.gameId }, { replaceModId: id });
  }

  // ---------------------------------------------------------------- upkeep

  /** Deletes stored payloads that no installed mod or restore point uses. */
  async collectGarbage(): Promise<number> {
    const referenced = new Set<string>();
    for (const m of this.installed()) for (const f of m.files) referenced.add(f.payloadSha256);
    for (const r of this.db.all<{ state_json: string }>('SELECT state_json FROM backups')) {
      for (const m of fromJson<InstalledMod[]>(r.state_json, [])) for (const f of m.files ?? []) referenced.add(f.payloadSha256);
    }
    return this.store.collectGarbage(referenced);
  }

  /** At start-up: finish or undo changes that were interrupted by a crash. */
  async recoverInterrupted(): Promise<void> {
    for (const instance of this.instances.list()) {
      try {
        const fixed = await recoverJournal(this.ctxFor(instance), this.layers(instance.id));
        if (fixed) {
          this.log.warn('Recovered an interrupted mod operation', { instance: instance.name, paths: fixed.length });
          this.notifications.add('info', 'Unfinished mod change repaired', `"${instance.name}" was restored to a consistent state after Underune closed unexpectedly.`);
        }
      } catch (err) {
        this.log.error('Recovery failed', { instance: instance.name, error: String(err) });
      }
    }
  }

  async cleanupTemp(): Promise<void> {
    for (const id of [...this.plans.keys()]) await this.discard(id);
    await rm(this.paths.temp, { recursive: true, force: true }).catch(() => undefined);
    await ensureDir(this.paths.temp);
  }
}
/* Made by Crumbs + 21kid */
