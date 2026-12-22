/**
 * GameService - the single source of truth about installed games.
 *
 * scan():   find Steam -> read libraries + manifests -> verify real files ->
 *           store results in SQLite -> broadcast "games.changed".
 * A manually selected folder always wins over Steam detection for that game.
 * Results are persisted, so the UI can show the last known state instantly
 * at start-up while a fresh background scan runs.
 */
import { copyFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { GAME_IDS, GAMES, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import type { GameArtwork, GameInstallation, GameState, ScanReport, SteamLibraryInfo } from '@shared/types';
import type { Database } from '../db/database';
import { fromJson, toJson } from '../db/database';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { NotificationService } from '../core/notifications';
import type { SettingsService } from '../settings/settingsService';
import type { AppPaths } from '../core/paths';
import { hashFile, nowIso, pathExists } from '../core/fsx';
import { findSteamRoots, defaultLocatorEnv, type SteamLocatorEnv } from '../steam/steamLocator';
import { scanSteamLibraries, type SteamAppManifest } from '../steam/libraryScanner';
import { findSteamArtwork } from '../steam/artwork';
import { verifyInstallation } from './verifier';
import { dataPath as layoutDataPath, detectLayout } from './layout';

export interface InstanceStats {
  count: number;
  installedModCount: number;
  defaultInstanceId: string | null;
}

interface InstallRow {
  game_id: string;
  status: GameInstallation['status'];
  path: string | null;
  source: GameInstallation['source'];
  steam_library: string | null;
  executable: string | null;
  version_json: string;
  chapters_json: string;
  problems_json: string;
  detected_at: string | null;
  verified_at: string | null;
}

export const emptyInstallation = (gameId: GameId): GameInstallation => ({
  gameId,
  status: 'not-installed',
  path: null,
  source: null,
  steamLibrary: null,
  executable: null,
  version: { displayVersion: null, steamBuildId: null, dataBuiltAt: null, bytecodeVersion: null, dataSha256: null },
  chapters: [],
  problems: [GAMES[gameId].missingMessage],
  detectedAt: null,
  verifiedAt: null
});

export class GameService {
  private steamRoot: string | null = null;
  private scanning: Promise<ScanReport> | null = null;
  private lastReport: ScanReport | null = null;
  statsProvider: (gameId: GameId) => InstanceStats = () => ({ count: 0, installedModCount: 0, defaultInstanceId: null });

  constructor(
    private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly notifications: NotificationService,
    private readonly paths: AppPaths,
    private readonly locatorEnv: SteamLocatorEnv = defaultLocatorEnv()
  ) {
    const row = this.db.get<{ report_json: string }>('SELECT report_json FROM scan_reports ORDER BY id DESC LIMIT 1');
    this.lastReport = row ? fromJson<ScanReport | null>(row.report_json, null) : null;
    this.steamRoot = this.lastReport?.steamRoot ?? null;
  }

  get isScanning(): boolean {
    return this.scanning !== null;
  }

  getSteamRoot(): string | null {
    return this.steamRoot;
  }

  lastScan(): ScanReport | null {
    return this.lastReport;
  }

  // ---------------------------------------------------------------- reads

  getInstallation(gameId: GameId): GameInstallation {
    const row = this.db.get<InstallRow>('SELECT * FROM game_installs WHERE game_id = ?', gameId);
    if (!row) return emptyInstallation(gameId);
    return {
      gameId,
      status: this.scanning ? 'scanning' : row.status,
      path: row.path,
      source: row.source,
      steamLibrary: row.steam_library,
      executable: row.executable,
      version: fromJson(row.version_json, emptyInstallation(gameId).version),
      chapters: fromJson(row.chapters_json, []),
      problems: fromJson(row.problems_json, []),
      detectedAt: row.detected_at,
      verifiedAt: row.verified_at
    };
  }

  /** Throws a friendly error unless the game is installed and verified. */
  requireInstalled(gameId: GameId): GameInstallation {
    const inst = this.getInstallation(gameId);
    if (inst.status !== 'installed' || !inst.path) {
      throw new UnderuneError('GAME_NOT_INSTALLED', GAMES[gameId].missingMessage, {
        hint: inst.problems[0] && inst.problems[0] !== GAMES[gameId].missingMessage ? inst.problems[0] : undefined
      });
    }
    return inst;
  }

  artwork(gameId: GameId): GameArtwork {
    const custom = this.settings.get().appearance.customArtwork[gameId];
    if (custom) return { hero: `underune-art://custom/${gameId}?v=${encodeURIComponent(custom)}`, logo: null, portrait: null, origin: 'custom' };
    const files = findSteamArtwork(this.steamRoot, GAMES[gameId].steamAppId);
    const url = (kind: string, file: string | null) => (file ? `underune-art://steam/${GAMES[gameId].steamAppId}/${kind}` : null);
    const art = { hero: url('hero', files.hero), logo: url('logo', files.logo), portrait: url('portrait', files.portrait) };
    return { ...art, origin: art.hero || art.logo || art.portrait ? 'steam-cache' : 'none' };
  }

  /** Resolves an underune-art:// request to a real file, or null. Only known files are served. */
  resolveArtworkFile(host: string, parts: string[]): string | null {
    if (host === 'custom') {
      const gameId = parts[0];
      if (!GAME_IDS.includes(gameId as GameId)) return null;
      return this.settings.get().appearance.customArtwork[gameId as GameId];
    }
    if (host === 'steam') {
      const appId = Number(parts[0]);
      const kind = parts[1];
      if (!Object.values(GAMES).some((g) => g.steamAppId === appId)) return null;
      const files = findSteamArtwork(this.steamRoot, appId);
      return kind === 'hero' ? files.hero : kind === 'logo' ? files.logo : kind === 'portrait' ? files.portrait : null;
    }
    return null;
  }

  list(): GameState[] {
    const s = this.settings.get();
    return GAME_IDS.map((gameId) => {
      const installation = this.getInstallation(gameId);
      const stats = this.statsProvider(gameId);
      return {
        definition: GAMES[gameId],
        installation,
        artwork: this.artwork(gameId),
        instanceCount: stats.count,
        installedModCount: stats.installedModCount,
        defaultInstanceId: stats.defaultInstanceId,
        vanillaChapter: s.games.vanillaChapter[gameId],
        locked: installation.status !== 'installed'
      };
    });
  }

  getState(gameId: GameId): GameState {
    return this.list().find((g) => g.definition.id === gameId)!;
  }

  // ---------------------------------------------------------------- scanning

  scan(): Promise<ScanReport> {
    if (!this.scanning) {
      this.scanning = this.doScan().finally(() => {
        this.scanning = null;
        this.events.emit('games.changed', this.list());
      });
      this.events.emit('games.changed', this.list());
    }
    return this.scanning;
  }

  private async doScan(): Promise<ScanReport> {
    const started = Date.now();
    const warnings: string[] = [];
    const hadPreviousScan = this.lastReport !== null;
    const before = new Map(GAME_IDS.map((id) => [id, this.getInstallationRaw(id)]));
    const roots = await findSteamRoots(this.locatorEnv);
    this.steamRoot = roots[0]?.path ?? null;
    if (!this.steamRoot) warnings.push('Steam was not found on this computer. You can still select game folders manually.');

    // Every detected Steam root is scanned. The first one (the registry's
    // answer on Windows) wins when two roots know the same game.
    const libraries: SteamLibraryInfo[] = [];
    const manifests = new Map<number, SteamAppManifest>();
    const listedWithoutManifest = new Map<number, string>();
    for (const root of roots) {
      try {
        const scan = await scanSteamLibraries(root.path, GAME_IDS.map((id) => GAMES[id].steamAppId));
        for (const lib of scan.libraries) {
          if (!libraries.some((l) => l.path.toLowerCase() === lib.path.toLowerCase())) libraries.push(lib);
        }
        for (const [appId, m] of scan.manifests) if (!manifests.has(appId)) manifests.set(appId, m);
        for (const [appId, lib] of scan.listedWithoutManifest) if (!manifests.has(appId)) listedWithoutManifest.set(appId, lib);
        warnings.push(...scan.warnings);
      } catch (err) {
        warnings.push(`Steam libraries in ${root.path} could not be scanned: ${(err as Error).message}`);
      }
    }
    for (const appId of manifests.keys()) listedWithoutManifest.delete(appId);

    const manualPaths = this.settings.get().games.manualPaths;
    const found: ScanReport['found'] = [];
    for (const gameId of GAME_IDS) {
      const def = GAMES[gameId];
      const manual = manualPaths[gameId];
      const manifest = manifests.get(def.steamAppId) ?? null;
      let installation: GameInstallation;
      if (manual) {
        installation = await this.verifyPath(gameId, manual, 'manual', null);
      } else if (manifest) {
        installation = await this.verifyPath(gameId, manifest.gamePath, 'steam', manifest);
        if (!manifest.fullyInstalled && installation.status === 'installed') {
          installation.status = 'needs-verification';
          installation.problems.unshift(`Steam reports this game is not fully installed (state ${manifest.stateFlags}). Finish the update or verify files in Steam.`);
        }
      } else if (listedWithoutManifest.has(def.steamAppId)) {
        installation = emptyInstallation(gameId);
        installation.status = 'needs-verification';
        installation.steamLibrary = listedWithoutManifest.get(def.steamAppId) ?? null;
        installation.problems = [`Steam lists ${def.title} in a library, but its app manifest is missing. Verify the game in Steam or select its folder manually.`];
      } else {
        installation = emptyInstallation(gameId);
      }
      this.saveInstallation(installation);
      const prev = before.get(gameId);
      found.push({ gameId, status: installation.status, path: installation.path, message: this.describeChange(gameId, prev, installation) });
    }

    this.db.transaction(() => {
      this.db.run('DELETE FROM steam_libraries');
      for (const lib of libraries) {
        this.db.run(
          'INSERT INTO steam_libraries (path, label, app_ids_json, exists_flag, scanned_at) VALUES (?, ?, ?, ?, ?)',
          lib.path, lib.label, toJson(lib.appIds), lib.exists ? 1 : 0, nowIso()
        );
      }
    });

    const report: ScanReport = {
      steamRoot: this.steamRoot,
      steamRootSource: roots[0]?.source ?? null,
      libraries,
      found,
      warnings,
      durationMs: Date.now() - started,
      scannedAt: nowIso()
    };
    this.db.run('INSERT INTO scan_reports (report_json, created_at) VALUES (?, ?)', toJson(report), report.scannedAt);
    this.db.run('DELETE FROM scan_reports WHERE id NOT IN (SELECT id FROM scan_reports ORDER BY id DESC LIMIT 20)');
    this.lastReport = report;
    this.log.info('Steam scan finished', { steamRoot: this.steamRoot, libraries: libraries.length, found, ms: report.durationMs });
    if (hadPreviousScan) this.announceChanges(before);
    return report;
  }

  private getInstallationRaw(gameId: GameId): GameInstallation {
    const saved = this.scanning;
    this.scanning = null;
    try {
      return this.getInstallation(gameId);
    } finally {
      this.scanning = saved;
    }
  }

  private describeChange(gameId: GameId, prev: GameInstallation | undefined, next: GameInstallation): string {
    const title = GAMES[gameId].title;
    if (next.status === 'installed') {
      if (prev?.status === 'installed' && prev.path && next.path && prev.path.toLowerCase() !== next.path.toLowerCase())
        return `${title}: installation moved from ${prev.path} to ${next.path}.`;
      if (prev?.status !== 'installed') return `${title}: detected at ${next.path}.`;
      return `${title}: verified at ${next.path}.`;
    }
    return `${title}: ${next.problems[0] ?? next.status}`;
  }

  private announceChanges(before: Map<GameId, GameInstallation>): void {
    for (const gameId of GAME_IDS) {
      const prev = before.get(gameId);
      const next = this.getInstallationRaw(gameId);
      if (!prev) continue;
      if (prev.status !== 'installed' && next.status === 'installed') {
        const unlocked = gameId === 'deltarune' ? ' The full Deltarune experience is now unlocked.' : '';
        this.notifications.add('success', `${GAMES[gameId].title} detected`, `Found a verified installation at ${next.path}.${unlocked}`);
      } else if (prev.status === 'installed' && next.status !== 'installed') {
        this.notifications.add('warning', `${GAMES[gameId].title} is no longer available`, next.problems[0] ?? 'The installation could not be verified.');
      }
    }
  }

  private async verifyPath(gameId: GameId, path: string, source: 'steam' | 'manual', manifest: SteamAppManifest | null): Promise<GameInstallation> {
    const result = await verifyInstallation(GAMES[gameId], path, { manual: source === 'manual' });
    const previous = this.getInstallationRaw(gameId);
    const sameFolder = previous.path?.toLowerCase() === path.toLowerCase();
    return {
      gameId,
      status: result.status,
      path,
      source,
      steamLibrary: manifest?.libraryPath ?? null,
      executable: result.executable,
      version: {
        ...result.version,
        steamBuildId: manifest?.buildId ?? null,
        // keep a previously computed hash only if the data file did not change
        dataSha256: sameFolder && previous.version.dataBuiltAt === result.version.dataBuiltAt ? previous.version.dataSha256 : null
      },
      chapters: result.chapters,
      problems: result.problems,
      detectedAt: nowIso(),
      verifiedAt: nowIso()
    };
  }

  private saveInstallation(i: GameInstallation): void {
    this.db.run(
      `INSERT INTO game_installs (game_id, status, path, source, steam_library, executable, version_json, chapters_json, problems_json, detected_at, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(game_id) DO UPDATE SET status=excluded.status, path=excluded.path, source=excluded.source,
         steam_library=excluded.steam_library, executable=excluded.executable, version_json=excluded.version_json,
         chapters_json=excluded.chapters_json, problems_json=excluded.problems_json, detected_at=excluded.detected_at,
         verified_at=excluded.verified_at`,
      i.gameId, i.status, i.path, i.source, i.steamLibrary, i.executable, toJson(i.version), toJson(i.chapters),
      toJson(i.problems), i.detectedAt, i.verifiedAt
    );
  }

  // ---------------------------------------------------------------- actions

  async verify(gameId: GameId): Promise<GameState> {
    const current = this.getInstallationRaw(gameId);
    if (!current.path) {
      await this.scan();
      return this.getState(gameId);
    }
    const manifest = null;
    const next = await this.verifyPath(gameId, current.path, current.source ?? 'manual', manifest);
    next.steamLibrary = current.steamLibrary;
    next.version.steamBuildId = current.version.steamBuildId;
    this.saveInstallation(next);
    this.events.emit('games.changed', this.list());
    return this.getState(gameId);
  }

  async setManualPath(gameId: GameId, path: string): Promise<GameState> {
    const result = await verifyInstallation(GAMES[gameId], path, { manual: true });
    if (result.status === 'invalid-path' || result.status === 'files-missing') {
      throw new UnderuneError('INVALID_INPUT', result.problems[0] ?? 'That folder could not be verified.', {
        hint: 'Select the folder that contains the game executable (for example the folder Steam shows under "Browse local files").'
      });
    }
    this.settings.update({ games: { manualPaths: { [gameId]: path } } });
    const installation = await this.verifyPath(gameId, path, 'manual', null);
    this.saveInstallation(installation);
    this.log.info('Manual game location saved', { gameId, path, status: installation.status });
    this.events.emit('games.changed', this.list());
    return this.getState(gameId);
  }

  async clearManualPath(gameId: GameId): Promise<GameState> {
    this.settings.update({ games: { manualPaths: { [gameId]: null } } });
    await this.scan();
    return this.getState(gameId);
  }

  setVanillaChapter(gameId: GameId, chapter: number | null): GameState {
    if (chapter !== null) {
      const inst = this.getInstallationRaw(gameId);
      const c = inst.chapters.find((x) => x.number === chapter);
      if (!c || !c.available) throw new UnderuneError('CHAPTER_UNAVAILABLE', 'This chapter is not available through your installed Deltarune version.');
    }
    this.settings.update({ games: { vanillaChapter: { [gameId]: chapter } } });
    this.events.emit('games.changed', this.list());
    return this.getState(gameId);
  }

  async setCustomArtwork(gameId: GameId, sourceFile: string): Promise<GameState> {
    const ext = extname(sourceFile).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) throw new UnderuneError('INVALID_INPUT', 'Choose a PNG, JPG or WebP image.');
    if ((await stat(sourceFile)).size > 15 * 1024 * 1024) throw new UnderuneError('INVALID_INPUT', 'The image is larger than 15 MB.');
    const target = join(this.paths.artwork, `${gameId}-${Date.now()}${ext}`);
    await copyFile(sourceFile, target);
    this.settings.update({ appearance: { customArtwork: { [gameId]: target } } });
    this.events.emit('games.changed', this.list());
    return this.getState(gameId);
  }

  clearCustomArtwork(gameId: GameId): GameState {
    this.settings.update({ appearance: { customArtwork: { [gameId]: null } } });
    this.events.emit('games.changed', this.list());
    return this.getState(gameId);
  }

  async computeDataHash(gameId: GameId): Promise<string> {
    const inst = this.requireInstalled(gameId);
    const layout = await detectLayout(inst.path!, GAMES[gameId]);
    const data = layout ? layoutDataPath(layout) : join(inst.path!, GAMES[gameId].windows.dataFile);
    if (!(await pathExists(data))) throw new UnderuneError('GAME_FILES_MISSING', `${layout?.dataFile ?? 'data.win'} is missing.`);
    const hash = await hashFile(data);
    inst.version.dataSha256 = hash;
    this.saveInstallation(inst);
    this.events.emit('games.changed', this.list());
    return hash;
  }
}
/* Made by Crumbs + 21kid */
