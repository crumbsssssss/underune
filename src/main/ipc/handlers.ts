/**
 * Maps every IPC method from src/shared/ipc.ts to the service that does the
 * work. Handlers stay thin: validate input, call a service, return data.
 * Native dialogs live here because they need the BrowserWindow.
 */
import { app, clipboard, dialog, shell, type BrowserWindow } from 'electron';
import { basename, join } from 'node:path';
import { GAMES, isGameId, steamInstallUri, steamStoreUrl, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import type { ApiArgs, ApiMethod, ApiResult } from '@shared/ipc';
import type { Services } from '../services';
import { emptyFolder, storageUsage, writeDiagnostics } from '../system/storage';
import { hashBuffer, pathExists } from '../core/fsx';
import { readFile, writeFile } from 'node:fs/promises';
import { validatePublishFile } from '../mods/publishValidation';
import { encodeVcdiff } from '../mods/vcdiff';

export type Handlers = { [M in ApiMethod]?: (...args: ApiArgs<M>) => ApiResult<M> | Promise<ApiResult<M>> };

const requireGame = (gameId: unknown): GameId => {
  if (!isGameId(gameId)) throw new UnderuneError('INVALID_INPUT', 'Unknown game.');
  return gameId;
};

export function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'steam:';
  } catch {
    return false;
  }
}

export interface HandlerHooks {
  /** Called after the Custom theme's icon was saved (the main process re-applies the app icon). */
  onCustomIcon?: () => void;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function createHandlers(s: Services, getWindow: () => BrowserWindow | null, hooks: HandlerHooks = {}): Handlers {
  const openDialog = async (options: Electron.OpenDialogOptions): Promise<string[]> => {
    const win = getWindow();
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled ? [] : r.filePaths;
  };
  const saveDialog = async (options: Electron.SaveDialogOptions): Promise<string | null> => {
    const win = getWindow();
    const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    return r.canceled || !r.filePath ? null : r.filePath;
  };
  const openFolder = async (p: string) => {
    if (!(await pathExists(p))) throw new UnderuneError('NOT_FOUND', 'That folder does not exist anymore.', { hint: p });
    const err = await shell.openPath(p);
    if (err) throw new UnderuneError('IO', `The folder could not be opened: ${err}`);
  };

  return {
    // --- application -----------------------------------------------------
    'app.setCustomIcon': async (pngDataUrl) => {
      const prefix = 'data:image/png;base64,';
      if (typeof pngDataUrl !== 'string' || !pngDataUrl.startsWith(prefix) || pngDataUrl.length > 3_000_000) {
        throw new UnderuneError('INVALID_INPUT', 'Invalid icon image.');
      }
      const png = Buffer.from(pngDataUrl.slice(prefix.length), 'base64');
      if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new UnderuneError('INVALID_INPUT', 'Invalid icon image.');
      await writeFile(join(s.paths.root, 'custom-icon.png'), png);
      hooks.onCustomIcon?.();
    },
    'updates.status': () => s.updates.status(),
    'updates.check': () => s.updates.check(true),
    'updates.download': () => s.updates.download(),
    'updates.install': () => s.updates.install(),
    'updates.releases': () => s.updates.releases(),
    'updates.installVersion': (version) => s.updates.installVersion(String(version)),
    'app.getInfo': () => ({
      name: 'Underune',
      version: s.appVersion,
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      dataDir: s.paths.root,
      logsDir: s.paths.logs,
      isPackaged: app.isPackaged
    }),
    'app.openPath': async (kind) => {
      const map = { data: s.paths.root, logs: s.paths.logs, downloads: s.paths.downloads, instances: s.paths.instances, backups: s.paths.backups, mods: s.paths.modStore };
      if (!(kind in map)) throw new UnderuneError('INVALID_INPUT', 'Unknown folder.');
      await openFolder(map[kind]);
    },
    'app.openExternal': async (url) => {
      if (!isSafeExternalUrl(url)) throw new UnderuneError('INVALID_INPUT', 'Only web and Steam links can be opened.');
      await shell.openExternal(url);
    },
    'app.copyText': (text) => clipboard.writeText(String(text).slice(0, 2_000_000)),
    'app.getStorageUsage': () => storageUsage(s.paths),
    'app.clearCache': async () => ({ freedBytes: await emptyFolder(s.paths.cache) }),
    'app.clearTemp': async () => ({ freedBytes: await emptyFolder(s.paths.temp) }),
    'app.getLogs': (limit) => s.logSink.recent(Number(limit) || 500),
    'app.tasks': () => s.tasks.list(),
    'app.exportDiagnostics': async () => {
      const target = await saveDialog({
        title: 'Export diagnostics',
        defaultPath: join(app.getPath('desktop'), `underune-diagnostics-${new Date().toISOString().slice(0, 10)}.json`),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      });
      if (!target) return null;
      await writeDiagnostics(
        target,
        {
          app: { version: s.appVersion, dataDir: s.paths.root },
          games: s.games.list().map((g) => ({ id: g.definition.id, status: g.installation.status, source: g.installation.source, version: g.installation.version, chapters: g.installation.chapters.length, problems: g.installation.problems })),
          lastScan: s.games.lastScan(),
          instances: s.instances.list().map((i) => ({ id: i.id, game: i.gameId, saveMode: i.saveMode, mods: i.modCount, status: i.status })),
          settings: { ...s.settings.get(), community: { serverUrl: s.settings.get().community.serverUrl ? '[configured]' : null } }
        },
        s.logSink.recent(1000).map((l) => `${l.at} ${l.message}`)
      );
      return { path: target };
    },

    // --- settings --------------------------------------------------------
    'settings.get': () => s.settings.get(),
    'settings.update': (patch) => s.settings.update(patch),
    'settings.reset': () => s.settings.reset(),
    'settings.export': async () => {
      const target = await saveDialog({ title: 'Export settings', defaultPath: 'underune-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (!target) return null;
      await s.settings.exportTo(target);
      return { path: target };
    },
    'settings.import': async () => {
      const [file] = await openDialog({ title: 'Import settings', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
      return file ? s.settings.importFrom(file) : null;
    },
    'settings.chooseDirectory': async (title) => (await openDialog({ title: String(title), properties: ['openDirectory', 'createDirectory'] }))[0] ?? null,
    'settings.chooseFile': async (title, extensions) =>
      (await openDialog({ title: String(title), properties: ['openFile'], ...((extensions ?? []).length ? { filters: [{ name: 'Files', extensions: (extensions ?? []).map(String) }] } : {}) }))[0] ?? null,

    // --- games -----------------------------------------------------------
    'games.list': () => s.games.list(),
    'games.rescanSteam': () => s.games.scan(),
    'games.lastScan': () => s.games.lastScan(),
    'games.verify': (gameId) => s.games.verify(requireGame(gameId)),
    'games.browseForGame': async (gameId) => {
      const id = requireGame(gameId);
      const [dir] = await openDialog({ title: `Select the ${GAMES[id].title} folder`, properties: ['openDirectory'] });
      return dir ? s.games.setManualPath(id, dir) : null;
    },
    'games.setManualPath': (gameId, path) => s.games.setManualPath(requireGame(gameId), String(path)),
    'games.clearManualPath': (gameId) => s.games.clearManualPath(requireGame(gameId)),
    'games.openFolder': async (gameId) => {
      const inst = s.games.getInstallation(requireGame(gameId));
      if (!inst.path) throw new UnderuneError('GAME_NOT_INSTALLED', GAMES[inst.gameId].missingMessage);
      await openFolder(inst.path);
    },
    'games.openSteam': async (gameId, kind) => {
      const def = GAMES[requireGame(gameId)];
      await shell.openExternal(kind === 'install' ? steamInstallUri(def.steamAppId) : steamStoreUrl(def.steamAppId));
    },
    'games.setVanillaChapter': (gameId, chapter) => s.games.setVanillaChapter(requireGame(gameId), chapter === null ? null : Number(chapter)),
    'games.chooseArtwork': async (gameId) => {
      const [file] = await openDialog({ title: 'Choose artwork', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      return file ? s.games.setCustomArtwork(requireGame(gameId), file) : null;
    },
    'games.clearArtwork': (gameId) => s.games.clearCustomArtwork(requireGame(gameId)),
    'games.computeDataHash': (gameId) => s.games.computeDataHash(requireGame(gameId)),

    // --- instances -------------------------------------------------------
    'instances.list': () => s.instances.list(),
    'instances.create': (input) => s.instances.create(input),
    'instances.rename': (id, name) => s.instances.rename(String(id), String(name)),
    'instances.duplicate': (id, name) => s.instances.duplicate(String(id), String(name)),
    'instances.delete': (id) => s.instances.delete(String(id)),
    'instances.setDefault': (id) => s.instances.setDefault(String(id)),
    'instances.update': (id, patch) => s.instances.update(String(id), patch ?? {}),
    'instances.openFolder': async (id, which) => {
      const i = s.instances.get(String(id));
      await openFolder(which === 'saves' ? i.savesPath : which === 'root' ? join(i.gamePath, '..') : i.gamePath);
    },
    'instances.verify': (id) => s.instances.verify(String(id)),

    // --- launching -------------------------------------------------------
    'launch.start': (req) => s.launcher.start(req),
    'launch.stop': (runId) => s.launcher.stop(String(runId)),
    'launch.running': () => s.launcher.running(),
    'launch.recent': (limit) => s.launcher.recent(Number(limit) || 10),

    'instances.resetToVanilla': async (id) => {
      await s.mods.resetToVanilla(String(id));
      return s.instances.get(String(id));
    },

    // --- mod sources & browsing -----------------------------------------
    'mods.sources': () => s.sources.list(),
    'mods.browse': (q) => {
      const query = { ...q, gameId: requireGame(q?.gameId), page: Math.max(1, Number(q?.page) || 1), perPage: Math.min(50, Math.max(5, Number(q?.perPage) || s.settings.get().mods.perPage)) };
      if (q.source === 'local') throw new UnderuneError('INVALID_INPUT', 'Local files are installed with "Install from file".');
      return s.sources.get(q.source).browse(query);
    },
    'mods.details': (source, id, gameId) => s.sources.get(source).details(String(id), requireGame(gameId)),
    'mods.categories': (source, gameId) => s.sources.get(source).categories(requireGame(gameId)),

    // --- mod installation -------------------------------------------------
    'mods.prepareRemote': (req) => s.mods.prepareRemote({ ...req, gameId: requireGame(req.gameId), modId: String(req.modId), fileId: String(req.fileId), instanceId: String(req.instanceId) }),
    'mods.prepareLocal': async (req) => {
      let file = req?.filePath ?? null;
      if (!file) {
        [file] = await openDialog({
          title: 'Install a mod from a file',
          properties: ['openFile'],
          filters: [{ name: 'Mods (.zip, .7z, .rar, .xdelta)', extensions: ['zip', '7z', 'rar', 'xdelta', 'vcdiff', 'xdelta3'] }]
        });
      }
      if (!file) return null;
      const name = basename(file).replace(/\.(zip|7z|rar|xdelta3?|vcdiff)$/i, '');
      return s.mods.prepareFromFile(String(req.instanceId), file, {
        source: 'local', sourceModId: name, sourceFileId: null, name, version: null, author: null, pageUrl: null, thumbnailUrl: null, remoteUpdatedAt: null
      });
    },
    'mods.confirmInstall': (planId, answers) => s.mods.confirm(String(planId), answers ?? {}),
    'mods.discardPlan': (planId) => s.mods.discard(String(planId)),
    'mods.installed': (filter) => s.mods.installed(filter ?? {}),
    'mods.setEnabled': (id, enabled) => s.mods.setEnabled(String(id), !!enabled),
    'mods.uninstall': (id) => s.mods.uninstall(String(id)),
    'mods.reorder': (instanceId, ids) => s.mods.reorder(String(instanceId), (ids ?? []).map(String)),
    'mods.conflicts': (instanceId) => s.mods.conflicts(String(instanceId)),
    'mods.checkUpdates': (instanceId) => s.mods.checkUpdates(instanceId ? String(instanceId) : undefined),
    'mods.prepareUpdate': (id) => s.mods.prepareUpdate(String(id)),
    'mods.reinstall': (id) => s.mods.reinstall(String(id)),
    'mods.history': (instanceId) => s.mods.historyList(instanceId ? String(instanceId) : undefined),
    'mods.openStoreFolder': async (id) => {
      const mod = s.mods.get(String(id));
      const instance = s.instances.get(mod.instanceId);
      const first = mod.files[0];
      if (first) shell.showItemInFolder(join(instance.gamePath, ...first.targetPath.split('/')));
      else await openFolder(instance.gamePath);
    },

    // --- downloads ---------------------------------------------------------
    'downloads.list': () => s.downloads.list(),
    'downloads.pause': (id) => s.downloads.pause(String(id)),
    'downloads.resume': (id) => s.downloads.resume(String(id)),
    'downloads.cancel': (id) => s.downloads.cancel(String(id)),
    'downloads.retry': (id) => s.downloads.retry(String(id)),
    'downloads.clearHistory': () => s.downloads.clearHistory(),
    'downloads.openFolder': async (id) => {
      if (id) {
        const item = s.downloads.get(String(id));
        if (item.state === 'completed' && (await pathExists(item.destPath))) return shell.showItemInFolder(item.destPath);
      }
      await openFolder(s.paths.downloads);
    },

    // --- backups -------------------------------------------------------------
    'backups.list': (instanceId) => s.backups.list(String(instanceId)),
    'backups.createRestorePoint': (instanceId, label) => s.backups.createRestorePoint(String(instanceId), String(label ?? '')),
    'backups.restore': (backupId) => s.backups.restore(String(backupId)),
    'backups.delete': (backupId) => s.backups.delete(String(backupId)),
    'backups.restoreOriginalFiles': async (instanceId) => {
      await s.mods.restoreOriginalFiles(String(instanceId));
      return s.instances.get(String(instanceId));
    },

    // --- modpacks ------------------------------------------------------------
    'modpacks.browse': (q) => s.modpacks.browse({ ...(q ?? {}), gameId: q?.gameId && isGameId(q.gameId) ? q.gameId : undefined }),
    'modpacks.details': (source, id) => s.modpacks.details(source === 'local' ? 'local' : 'underune', String(id)),
    'modpacks.install': (source, id, target) => s.modpacks.install(source === 'local' ? 'local' : 'underune', String(id), target),
    'modpacks.importFile': async () => {
      const [file] = await openDialog({ title: 'Import a modpack', properties: ['openFile'], filters: [{ name: 'Underune modpack', extensions: ['underunepack', 'zip'] }] });
      return file ? s.modpacks.importFile(file) : null;
    },
    'modpacks.installed': () => s.modpacks.installed(),
    'modpacks.remove': (id) => s.modpacks.remove(String(id)),
    'modpacks.update': (id) => s.modpacks.update(String(id)),
    'modpacks.exportInstance': async (instanceId, meta) => {
      const inst = s.instances.get(String(instanceId));
      const target = await saveDialog({
        title: 'Export as modpack',
        defaultPath: join(app.getPath('documents'), `${(meta?.name || inst.name).replace(/[^A-Za-z0-9 ._-]+/g, '_')}.underunepack`),
        filters: [{ name: 'Underune modpack', extensions: ['underunepack'] }]
      });
      if (!target) return null;
      return { path: await s.modpacks.exportInstance(inst.id, meta, target) };
    },

    // --- community ---------------------------------------------------------
    'community.status': () => s.community.status(),
    'community.setServer': (url) => s.community.setServer(url),
    'community.register': (input) => s.community.register(input),
    'community.login': (input) => s.community.login(input),
    'community.logout': () => s.community.logout(),
    'community.feed': () => s.community.feed(),
    'community.creators': (q) => s.community.creators(q ?? {}),
    'community.creator': (username) => s.community.creator(String(username)),
    'community.updateProfile': (patch) => s.community.updateProfile(patch ?? {}),
    'community.uploadAvatar': async () => {
      const [file] = await openDialog({ title: 'Choose a profile picture', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
      return file ? s.community.uploadAvatar(file) : null;
    },
    'community.report': (input) => s.community.report(input),
    'community.moderationQueue': () => s.community.moderationQueue(),
    'community.moderate': (input) => s.community.moderate(input),
    'community.reports': () => s.community.reports(),
    'community.resolveReport': (id, note) => s.community.resolveReport(String(id), String(note ?? '')),
    'community.setVerified': (username, verified) => s.community.setVerified(String(username), !!verified),
    'community.postAnnouncement': (input) => s.community.postAnnouncement(input),

    // --- publishing --------------------------------------------------------
    'publish.myListings': () => s.community.myListings(),
    'publish.chooseFile': async (kind) => {
      const filters =
        kind === 'image'
          ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
          : kind === 'modpack'
            ? [{ name: 'Underune modpack', extensions: ['underunepack', 'zip'] }]
            : [{ name: 'Mod files', extensions: ['zip', '7z', 'rar', 'xdelta', 'vcdiff'] }, { name: 'Game data (data.win, game.ios, game.unx)', extensions: ['win', 'ios', 'unx'] }];
      return (await openDialog({ title: 'Choose a file', properties: ['openFile'], filters }))[0] ?? null;
    },
    'publish.chooseImages': async () => openDialog({ title: 'Choose screenshots', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] }),
    'publish.validateModFile': (filePath, gameId) => validatePublishFile(String(filePath), requireGame(gameId)),
    'publish.publishMod': async (input) => {
      const task = s.tasks.start(`Publishing "${input.name}"`, 'Checking the file');
      try {
        const r = await s.community.publishMod({ ...input, gameId: requireGame(input.gameId) }, (label, f) => task.update(f, label));
        task.done('Submitted for review');
        return r;
      } catch (err) {
        task.fail((err as Error).message);
        throw err;
      }
    },
    'publish.updateMod': (id, patch) => s.community.updateMod(String(id), patch ?? {}),
    'publish.uploadModVersion': async (id, input) => {
      const listing = (await s.community.myListings()).find((l) => l.id === id && l.kind === 'mod');
      if (!listing) throw new UnderuneError('NOT_FOUND', 'That mod is not one of your listings.');
      const task = s.tasks.start(`Uploading ${listing.name} ${input.version}`, '');
      try {
        const r = await s.community.uploadModVersion(String(id), input, listing.gameId, (label, f) => task.update(f, label));
        task.done('Submitted for review');
        return r;
      } catch (err) {
        task.fail((err as Error).message);
        throw err;
      }
    },
    'publish.publishModpack': (input) => s.community.publishModpack({ ...input, gameId: requireGame(input.gameId) }),
    'publish.withdraw': (kind, id) => s.community.withdraw(kind === 'modpack' ? 'modpack' : 'mod', String(id)),
    'publish.createPatch': async (input) => {
      const original = input?.originalPath;
      const modified = input?.modifiedPath;
      if (!original || !modified) throw new UnderuneError('INVALID_INPUT', 'Choose both the original and the modified file.');
      const output =
        input.outputPath ??
        (await saveDialog({ title: 'Save the patch', defaultPath: join(app.getPath('documents'), `${basename(modified).replace(/\.[^.]+$/, '')}.xdelta`), filters: [{ name: 'xdelta patch', extensions: ['xdelta'] }] }));
      if (!output) return null;
      const task = s.tasks.start('Creating patch', basename(modified));
      try {
        const [a, b] = await Promise.all([readFile(original), readFile(modified)]);
        task.update(0.3, 'Comparing files');
        const { patch, copiedBytes, addedBytes } = await encodeVcdiff(new Uint8Array(a), new Uint8Array(b));
        await writeFile(output, patch);
        task.done(`${(patch.length / 1024).toFixed(0)} KB patch`);
        return { outputPath: output, patchSizeBytes: patch.length, sourceSha256: hashBuffer(a), targetSha256: hashBuffer(b), copiedBytes, addedBytes };
      } catch (err) {
        task.fail((err as Error).message);
        throw err;
      }
    },

    // --- notifications ---------------------------------------------------
    'notifications.list': () => s.notifications.list(),
    'notifications.markRead': (ids) => s.notifications.markRead(ids === 'all' ? 'all' : (ids ?? []).map(String)),
    'notifications.clear': () => s.notifications.clear()
  };
}
/* Made by Crumbs + 21kid */
