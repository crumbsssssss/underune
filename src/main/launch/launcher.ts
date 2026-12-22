/**
 * Starts games and keeps track of the processes Underune launched.
 *
 * What gets started (all verified against the real games, see journal):
 *  - Vanilla:   the original installation, normal saves.
 *  - Instance:  the instance's private copy of the game.
 *  - Deltarune chapter N: DELTARUNE.exe -game data.win launcher, with the
 *    working directory set to chapterN_windows - exactly what the game's own
 *    chapter select does via game_change().
 *  - No chapter: DELTARUNE.exe from the game folder (opens chapter select).
 *
 * Separate saves:
 *  - Deltarune on Windows: LOCALAPPDATA is pointed at the instance's saves
 *    folder for the game process only. Several Deltarune instances can run at once.
 *  - Undertale, and every game on macOS / Linux: the SaveSwap moves saves
 *    in/out (one swapped game at a time).
 *
 * macOS / Linux (see games/layout.ts and launch/compat.ts): the native build
 * runs directly; the Windows build (what Steam installs for Proton) runs
 * through Steam's Proton in the game's own prefix, or through Wine.
 */
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { DELTARUNE_CHAPTER_ARGS, GAMES, chapterArgs, chapterFolderName, isGameId, steamRunUri, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import type { LaunchRequest, RecentLaunch, RunningProcess, SaveMode } from '@shared/types';
import type { Database } from '../db/database';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { NotificationService } from '../core/notifications';
import type { SettingsService } from '../settings/settingsService';
import type { GameService } from '../games/gameService';
import type { InstanceManager } from '../instances/instanceManager';
import { isFile, newId, nowIso } from '../core/fsx';
import { chapterDataFile, detectLayout, nativeLayoutKind, type LayoutKind } from '../games/layout';
import { compatDataDir, findCompatRunner, liveSaveDir as liveSaveDirFor, type CompatRunner } from './compat';
import type { ProcessProbe } from './processes';
import type { SaveSwap } from './saveSwap';

export type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

interface Tracked {
  info: RunningProcess;
  child: ChildProcess | null;
  launchRowId: number;
  usesSwap: boolean;
  poll: NodeJS.Timeout | null;
}

export interface LaunchPlan {
  executable: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  /** Process names to look for (the game itself, also when started through Proton / Wine). */
  processNames: string[];
  /** Folder the game writes its saves to (used by the save swap). */
  liveSaveDir: string;
  /** How the game is run: natively, or the Windows build through Proton / Wine. */
  via: 'native' | 'proton' | 'wine';
}

export class Launcher {
  private tracked = new Map<string, Tracked>();
  private recoveryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: Database,
    private readonly games: GameService,
    private readonly instances: InstanceManager,
    private readonly settings: SettingsService,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly notifications: NotificationService,
    private readonly saveSwap: SaveSwap,
    private readonly probe: ProcessProbe,
    private readonly openExternal: (url: string) => Promise<void>,
    private readonly spawnFn: SpawnFn = spawn,
    private readonly baseEnv: NodeJS.ProcessEnv = process.env,
    private readonly platform: NodeJS.Platform = process.platform
  ) {
    instances.isRunning = (id) => this.isInstanceRunning(id);
  }

  running(): RunningProcess[] {
    return [...this.tracked.values()].map((t) => ({ ...t.info }));
  }

  isInstanceRunning(instanceId: string): boolean {
    return [...this.tracked.values()].some((t) => t.info.instanceId === instanceId && t.info.state === 'running');
  }

  recent(limit: number): RecentLaunch[] {
    return this.db
      .all<{ id: number; game_id: GameId; instance_id: string; instance_name: string; chapter: number | null; launched_at: string; exited_at: string | null; exit_code: number | null }>(
        'SELECT * FROM launches ORDER BY id DESC LIMIT ?',
        Math.max(1, Math.min(limit, 100))
      )
      .map((r) => ({
        id: r.id,
        gameId: r.game_id,
        instanceId: r.instance_id,
        instanceName: r.instance_name,
        chapter: r.chapter,
        launchedAt: r.launched_at,
        exitedAt: r.exited_at,
        exitCode: r.exit_code
      }));
  }

  private emit(): void {
    this.events.emit('processes.changed', this.running());
  }

  /** Works out exactly what would be executed. Exposed for tests and diagnostics. */
  async plan(req: LaunchRequest): Promise<{ plan: LaunchPlan; instanceName: string; saveMode: SaveMode; chapter: number | null; usesSwap: boolean; dir: string; gameFolder: string }> {
    if (!isGameId(req.gameId)) throw new UnderuneError('INVALID_INPUT', 'Unknown game.');
    const def = GAMES[req.gameId];
    const installation = this.games.requireInstalled(req.gameId);
    let dir: string;
    let instanceName = 'Vanilla';
    let saveMode: SaveMode = 'shared';
    let savesPath: string | null = null;
    let defaultChapter: number | null = this.settings.get().games.vanillaChapter[req.gameId];

    if (req.instanceId === 'vanilla') {
      dir = installation.path!;
    } else {
      const inst = this.instances.get(req.instanceId);
      if (inst.gameId !== req.gameId) throw new UnderuneError('INVALID_INPUT', 'That instance belongs to a different game.');
      if (inst.status === 'creating') throw new UnderuneError('INSTANCE_BUSY', 'This instance is still being created.');
      if (this.instances.isBusy(inst.id)) throw new UnderuneError('INSTANCE_BUSY', 'Wait until the current operation on this instance has finished.');
      dir = inst.gamePath;
      instanceName = inst.name;
      saveMode = inst.saveMode;
      savesPath = inst.savesPath;
      defaultChapter = inst.selectedChapter;
    }

    const layout = await detectLayout(dir, def, this.platform);
    if (!layout || !(await isFile(layout.executable))) {
      const what = layout ? basename(layout.executable) : `${def.windows.executable} (or the macOS / Linux build of the game)`;
      throw new UnderuneError('GAME_FILES_MISSING', `${what} is missing from ${dir}.`, { hint: 'Verify the installation or recreate the instance.' });
    }

    const chapter = def.hasChapters ? (req.chapter === undefined ? defaultChapter : req.chapter) : null;
    let gameArgs: string[] = [];
    // Windows / Linux builds start in the game folder; the macOS runner in its Resources folder.
    let cwd = layout.kind === 'mac' ? layout.dataDir : dir;
    if (chapter !== null && chapter !== undefined) {
      const known = installation.chapters.find((c) => c.number === chapter);
      const chapterDir = join(layout.dataDir, known?.folder ?? chapterFolderName(chapter));
      const dataName = known?.available ? await chapterDataFile(chapterDir) : null;
      if (!known || !known.available || !dataName) {
        throw new UnderuneError('CHAPTER_UNAVAILABLE', 'This chapter is not available through your installed Deltarune version.', {
          hint: known?.reason ?? `No chapter ${chapter} data was found in ${dir}.`
        });
      }
      cwd = chapterDir;
      gameArgs = layout.kind === 'windows' ? [...DELTARUNE_CHAPTER_ARGS] : chapterArgs(dataName);
    }

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.baseEnv)) if (typeof v === 'string') env[k] = v;

    // --- how to run it on this computer -------------------------------------
    let executable = layout.executable;
    let args = gameArgs;
    let via: LaunchPlan['via'] = 'native';
    let runner: CompatRunner | null = null;
    let compatData: string | null = null;
    if (layout.kind !== nativeLayoutKind(this.platform)) {
      if (layout.kind !== 'windows') {
        throw new UnderuneError('INCOMPATIBLE', `This copy of ${def.title} is the ${layout.kind === 'mac' ? 'macOS' : 'Linux'} version, which cannot run on this computer.`, {
          hint: 'Install the game through Steam on this computer, or select a folder with the matching version.'
        });
      }
      const steamRoot = this.games.getSteamRoot();
      runner = findCompatRunner({ platform: this.platform, steamRoot, libraries: (this.games.lastScan()?.libraries ?? []).map((l) => l.path), env: this.baseEnv });
      if (!runner) {
        throw new UnderuneError('MISSING_DEPENDENCY', `This is the Windows version of ${def.title}, and ${this.platform === 'linux' ? 'neither Proton nor Wine' : 'Wine'} was found to run it.`, {
          hint: this.platform === 'linux'
            ? 'Install Proton in Steam (Library > Tools, or start the game once with Proton), or install Wine, then try again.'
            : 'Install the macOS version of the game through Steam, or install Wine (for example with Homebrew), then try again.'
        });
      }
      executable = runner.program;
      if (runner.kind === 'proton') {
        const library = installation.steamLibrary ?? steamRoot;
        if (!library || !steamRoot) throw new UnderuneError('MISSING_DEPENDENCY', 'Proton needs Steam, but the Steam folder was not found.', { hint: 'Scan for games again in Settings > Games.' });
        compatData = compatDataDir(library, def.steamAppId);
        await mkdir(compatData, { recursive: true });
        env.STEAM_COMPAT_DATA_PATH = compatData;
        env.STEAM_COMPAT_CLIENT_INSTALL_PATH = steamRoot;
        env.SteamAppId = String(def.steamAppId);
        env.SteamGameId = String(def.steamAppId);
        args = ['run', layout.executable, ...gameArgs];
        via = 'proton';
      } else {
        args = [layout.executable, ...gameArgs];
        via = 'wine';
      }
    }

    // Deltarune's Windows build reads LOCALAPPDATA from the environment (verified on Windows);
    // everywhere else separate saves use the save swap.
    const isolation = this.saveIsolationFor(req.gameId, layout.kind);
    const usesSwap = saveMode === 'isolated' && req.instanceId !== 'vanilla' && isolation === 'swap';
    if (saveMode === 'isolated' && req.instanceId !== 'vanilla' && isolation === 'environment' && savesPath) {
      env.LOCALAPPDATA = savesPath;
    }
    const liveSaveDir = this.platform === 'win32' && layout.kind === 'windows'
      ? this.saveSwap.liveFolder(def.saveFolderName)
      : liveSaveDirFor({ def, layout: layout.kind, platform: this.platform, env: this.baseEnv, runner, compatData });
    const processNames = [basename(layout.executable)];
    return {
      plan: { executable, args, cwd, env, processNames, liveSaveDir, via },
      instanceName, saveMode, chapter: chapter ?? null, usesSwap, dir, gameFolder: layout.kind === 'mac' ? dirname(layout.executable) : dir
    };
  }

  /** 'environment' only where verified (Deltarune's Windows build on Windows); otherwise the save swap. */
  private saveIsolationFor(gameId: GameId, layout: LayoutKind): 'environment' | 'swap' {
    const def = GAMES[gameId];
    return def.saveIsolation === 'environment' && layout === 'windows' && this.platform === 'win32' ? 'environment' : 'swap';
  }

  private async findRunning(names: string[]): Promise<number[]> {
    const pids: number[] = [];
    for (const n of names) pids.push(...(await this.probe.findByImageName(n)));
    return [...new Set(pids)];
  }

  /** Process names of an installation (for games started through Steam, or after a restart). */
  private async processNamesFor(gameId: GameId, dir: string | null): Promise<string[]> {
    const def = GAMES[gameId];
    const layout = dir ? await detectLayout(dir, def, this.platform).catch(() => null) : null;
    return [...new Set([layout ? basename(layout.executable) : def.windows.executable, def.windows.executable])];
  }

  async start(req: LaunchRequest): Promise<RunningProcess> {
    const def = GAMES[req.gameId];
    if (req.viaSteam) return this.startViaSteam(req);
    const { plan, instanceName, saveMode, chapter, usesSwap, dir, gameFolder } = await this.plan(req);

    // --- concurrency rules -------------------------------------------------
    const sameGame = [...this.tracked.values()].filter((t) => t.info.gameId === req.gameId && t.info.state === 'running');
    if (sameGame.some((t) => t.info.instanceId === req.instanceId)) {
      throw new UnderuneError('ALREADY_RUNNING', `${instanceName} is already running.`, { hint: 'Use "Stop" first if the game window is stuck.' });
    }
    const swapJournal = this.saveSwap.current();
    if (swapJournal && (usesSwap || GAMES[swapJournal.gameId].saveFolderName === def.saveFolderName)) {
      throw new UnderuneError('SAVE_CONFLICT', `An instance with separate saves ("${swapJournal.instanceName}") is running, and its saves are in the normal save folder right now.`, {
        hint: `Close that game first. ${def.title} uses one save folder here, so only one copy can use it at a time.`
      });
    }
    if (usesSwap) {
      const others = await this.findRunning(plan.processNames);
      if (others.length > 0) {
        throw new UnderuneError('SAVE_CONFLICT', `Close every running copy of ${def.title} before starting an instance with separate saves.`, {
          hint: `${def.title} keeps all saves in one folder here; Underune swaps this instance's saves in only while no other copy is running.`
        });
      }
    }

    // --- Steam ownership check for Undertale instances -----------------------
    if (def.needsSteamAppIdFile && req.instanceId !== 'vanilla') {
      // Steam reads steam_appid.txt from the working folder or the program's folder.
      for (const folder of new Set([dir, gameFolder])) {
        const appIdFile = join(folder, 'steam_appid.txt');
        if (!(await isFile(appIdFile))) await writeFile(appIdFile, String(def.steamAppId), 'ascii');
      }
      if (!(await this.probe.isSteamRunning())) {
        throw new UnderuneError('STEAM_NOT_RUNNING', 'Start Steam first, then launch this instance again.', {
          hint: 'Undertale asks Steam to confirm you own the game when it starts.'
        });
      }
    }

    if (usesSwap) {
      const inst = this.instances.get(req.instanceId);
      await this.saveSwap.activate({ gameId: req.gameId, saveFolderName: def.saveFolderName, instanceId: inst.id, instanceName: inst.name, instanceSavesDir: inst.savesPath, liveDir: plan.liveSaveDir, processNames: plan.processNames });
    }

    let child: ChildProcess;
    try {
      // On Linux / macOS the game gets its own process group, so "Stop" also ends Proton / Wine helpers.
      child = this.spawnFn(plan.executable, plan.args, { cwd: plan.cwd, env: plan.env, stdio: 'ignore', windowsHide: false, detached: this.platform !== 'win32' });
    } catch (err) {
      if (usesSwap) await this.saveSwap.restore();
      throw new UnderuneError('INTERNAL', `The game could not be started: ${(err as Error).message}`);
    }

    const runId = newId();
    const startedAt = nowIso();
    const launchRow = this.db.run(
      'INSERT INTO launches (game_id, instance_id, instance_name, chapter, launched_at) VALUES (?, ?, ?, ?, ?)',
      req.gameId, req.instanceId, instanceName, chapter, startedAt
    );
    const info: RunningProcess = {
      runId,
      pid: child.pid ?? null,
      gameId: req.gameId,
      instanceId: req.instanceId,
      instanceName,
      chapter,
      startedAt,
      viaSteam: false,
      saveMode,
      state: 'running',
      exitCode: null
    };
    const tracked: Tracked = { info, child, launchRowId: launchRow.lastInsertRowid, usesSwap, poll: null };
    this.tracked.set(runId, tracked);
    if (req.instanceId !== 'vanilla') this.instances.markPlayed(req.instanceId);

    child.once('error', (err) => {
      this.log.error('Game process error', { runId, error: String(err) });
      void this.finish(runId, -1, `The game could not be started: ${err.message}`);
    });
    child.once('exit', (code) => void this.finish(runId, code ?? 0));

    this.log.info('Game launched', { game: req.gameId, instance: instanceName, chapter, pid: child.pid, via: plan.via, program: plan.executable, args: plan.args, cwd: plan.cwd, saveMode, usesSwap });
    this.emit();
    return { ...info };
  }

  private async startViaSteam(req: LaunchRequest): Promise<RunningProcess> {
    if (req.instanceId !== 'vanilla') {
      throw new UnderuneError('INVALID_INPUT', 'Only the original (Vanilla) game can be started through Steam.', { hint: 'Instances are started directly by Underune.' });
    }
    const def = GAMES[req.gameId];
    const installation = this.games.requireInstalled(req.gameId);
    const processNames = await this.processNamesFor(req.gameId, installation.path);
    if ([...this.tracked.values()].some((t) => t.info.gameId === req.gameId && t.info.instanceId === 'vanilla' && t.info.state === 'running')) {
      throw new UnderuneError('ALREADY_RUNNING', `${def.title} is already running.`);
    }
    await this.openExternal(steamRunUri(def.steamAppId));
    const runId = newId();
    const startedAt = nowIso();
    const row = this.db.run('INSERT INTO launches (game_id, instance_id, instance_name, chapter, launched_at) VALUES (?, ?, ?, NULL, ?)', req.gameId, 'vanilla', 'Vanilla (Steam)', startedAt);
    const info: RunningProcess = {
      runId, pid: null, gameId: req.gameId, instanceId: 'vanilla', instanceName: 'Vanilla (Steam)', chapter: null,
      startedAt, viaSteam: true, saveMode: 'shared', state: 'running', exitCode: null
    };
    const tracked: Tracked = { info, child: null, launchRowId: row.lastInsertRowid, usesSwap: false, poll: null };
    this.tracked.set(runId, tracked);
    // Steam starts the game for us; find its process so we can show status and stop it.
    let seen = false;
    let checks = 0;
    tracked.poll = setInterval(async () => {
      checks++;
      const pids = await this.findRunning(processNames);
      if (pids.length > 0) {
        seen = true;
        if (info.pid === null) {
          info.pid = pids[0];
          this.emit();
        }
      } else if (seen || checks > 30) {
        void this.finish(runId, seen ? 0 : null, seen ? undefined : 'Steam did not start the game within 60 seconds.');
      }
    }, 2000);
    tracked.poll.unref?.();
    this.log.info('Game launched through Steam', { game: req.gameId });
    this.emit();
    return { ...info };
  }

  private async finish(runId: string, exitCode: number | null, error?: string): Promise<void> {
    const t = this.tracked.get(runId);
    if (!t || t.info.state === 'exited') return;
    if (t.poll) clearInterval(t.poll);
    t.info.state = 'exited';
    t.info.exitCode = exitCode;
    this.db.run('UPDATE launches SET exited_at = ?, exit_code = ? WHERE id = ?', nowIso(), exitCode, t.launchRowId);
    if (t.usesSwap) {
      try {
        await this.saveSwap.restore();
      } catch (err) {
        this.log.error('Restoring normal saves failed; will retry at next start-up', { error: String(err) });
        this.notifications.add('error', 'Saves could not be switched back yet', 'Underune will retry automatically. Your normal saves are safe in the set-aside folder.');
      }
    }
    const ranFor = Date.now() - new Date(t.info.startedAt).getTime();
    if (error) {
      this.notifications.add('error', `${t.info.instanceName} could not start`, error);
    } else if (exitCode !== 0 && exitCode !== null && ranFor < 8000 && !t.info.viaSteam) {
      this.notifications.add('warning', `${t.info.instanceName} closed right away`, `The game exited after ${Math.round(ranFor / 1000)}s with code ${exitCode}. Check the logs for details.`);
    }
    this.log.info('Game exited', { instance: t.info.instanceName, exitCode, seconds: Math.round(ranFor / 1000) });
    this.emit();
    setTimeout(() => {
      this.tracked.delete(runId);
      this.emit();
    }, 4000).unref?.();
  }

  async stop(runId: string): Promise<void> {
    const t = this.tracked.get(runId);
    if (!t || t.info.state !== 'running') throw new UnderuneError('NOT_FOUND', 'That game is not running.');
    const pid = t.child?.pid ?? t.info.pid;
    if (!pid) throw new UnderuneError('NOT_FOUND', 'The game process has not appeared yet.');
    this.log.info('Stopping game on request', { instance: t.info.instanceName, pid });
    await this.probe.killTree(pid);
    if (!t.child) await this.finish(runId, null);
  }

  /** At start-up: put normal saves back if a previous session ended abnormally. */
  async recoverSaveSwap(): Promise<void> {
    const journal = this.saveSwap.current();
    if (!journal) return;
    const names = journal.processNames?.length ? journal.processNames : [GAMES[journal.gameId].windows.executable];
    const tryRestore = async (): Promise<boolean> => {
      if ((await this.findRunning(names)).length > 0) return false;
      await this.saveSwap.restore();
      this.notifications.add('info', 'Normal saves restored', `Your normal ${GAMES[journal.gameId].title} saves were put back after the "${journal.instanceName}" session.`);
      return true;
    };
    if (await tryRestore()) return;
    this.log.info('A swapped-save game is still running; will restore normal saves when it closes');
    this.recoveryTimer = setInterval(async () => {
      if (await tryRestore().catch(() => false)) {
        clearInterval(this.recoveryTimer!);
        this.recoveryTimer = null;
      }
    }, 10_000);
    this.recoveryTimer.unref?.();
  }

  /** Called when the app quits. Returns a warning if saves are still swapped. */
  shutdownWarning(): string | null {
    const j = this.saveSwap.current();
    return j ? `"${j.instanceName}" is still running with its own saves. Underune will restore your normal saves the next time it starts after the game is closed.` : null;
  }
}
/* Made by Crumbs + 21kid */
