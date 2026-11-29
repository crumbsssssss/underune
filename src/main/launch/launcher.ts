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
 *  - Deltarune: LOCALAPPDATA is pointed at the instance's saves folder for
 *    the game process only. Several Deltarune instances can run at once.
 *  - Undertale: the SaveSwap moves saves in/out (one swapped game at a time).
 */
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { DELTARUNE_CHAPTER_ARGS, GAMES, chapterFolderName, isGameId, steamRunUri, type GameId } from '@shared/games';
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
    private readonly baseEnv: NodeJS.ProcessEnv = process.env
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
  async plan(req: LaunchRequest): Promise<{ plan: LaunchPlan; instanceName: string; saveMode: SaveMode; chapter: number | null; usesSwap: boolean; dir: string }> {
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

    const executable = join(dir, def.windows.executable);
    if (!(await isFile(executable))) {
      throw new UnderuneError('GAME_FILES_MISSING', `${def.windows.executable} is missing from ${dir}.`, { hint: 'Verify the installation or recreate the instance.' });
    }

    const chapter = def.hasChapters ? (req.chapter === undefined ? defaultChapter : req.chapter) : null;
    let args: string[] = [];
    let cwd = dir;
    if (chapter !== null && chapter !== undefined) {
      const known = installation.chapters.find((c) => c.number === chapter);
      const chapterDir = join(dir, chapterFolderName(chapter));
      if (!known || !known.available || !(await isFile(join(chapterDir, 'data.win')))) {
        throw new UnderuneError('CHAPTER_UNAVAILABLE', 'This chapter is not available through your installed Deltarune version.', {
          hint: known?.reason ?? `No chapter ${chapter} data was found in ${dir}.`
        });
      }
      cwd = chapterDir;
      args = [...DELTARUNE_CHAPTER_ARGS];
    }

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.baseEnv)) if (typeof v === 'string') env[k] = v;
    const usesSwap = saveMode === 'isolated' && req.instanceId !== 'vanilla' && def.saveIsolation === 'swap';
    if (saveMode === 'isolated' && req.instanceId !== 'vanilla' && def.saveIsolation === 'environment' && savesPath) {
      env.LOCALAPPDATA = savesPath;
    }
    return { plan: { executable, args, cwd, env }, instanceName, saveMode, chapter: chapter ?? null, usesSwap, dir };
  }

  async start(req: LaunchRequest): Promise<RunningProcess> {
    const def = GAMES[req.gameId];
    if (req.viaSteam) return this.startViaSteam(req);
    const { plan, instanceName, saveMode, chapter, usesSwap, dir } = await this.plan(req);

    // --- concurrency rules -------------------------------------------------
    const sameGame = [...this.tracked.values()].filter((t) => t.info.gameId === req.gameId && t.info.state === 'running');
    if (sameGame.some((t) => t.info.instanceId === req.instanceId)) {
      throw new UnderuneError('ALREADY_RUNNING', `${instanceName} is already running.`, { hint: 'Use "Stop" first if the game window is stuck.' });
    }
    if (def.saveIsolation === 'swap') {
      if (this.saveSwap.current()) {
        throw new UnderuneError('SAVE_CONFLICT', 'An Undertale instance with separate saves is running, and its saves are in the shared save folder right now.', {
          hint: 'Close that game first. Undertale always uses one save folder, so only one copy can use it at a time.'
        });
      }
      if (usesSwap) {
        const others = await this.probe.findByImageName(def.windows.executable);
        if (others.length > 0) {
          throw new UnderuneError('SAVE_CONFLICT', 'Close every running copy of Undertale before starting an instance with separate saves.', {
            hint: 'Undertale keeps all saves in one folder; Underune swaps this instance\'s saves in only while no other copy is running.'
          });
        }
      }
    }

    // --- Steam ownership check for Undertale instances -----------------------
    if (def.needsSteamAppIdFile && req.instanceId !== 'vanilla') {
      const appIdFile = join(dir, 'steam_appid.txt');
      if (!(await isFile(appIdFile))) await writeFile(appIdFile, String(def.steamAppId), 'ascii');
      if (!(await this.probe.isSteamRunning())) {
        throw new UnderuneError('STEAM_NOT_RUNNING', 'Start Steam first, then launch this instance again.', {
          hint: 'Undertale asks Steam to confirm you own the game when it starts.'
        });
      }
    }

    if (usesSwap) {
      const inst = this.instances.get(req.instanceId);
      await this.saveSwap.activate({ gameId: req.gameId, saveFolderName: def.saveFolderName, instanceId: inst.id, instanceName: inst.name, instanceSavesDir: inst.savesPath });
    }

    let child: ChildProcess;
    try {
      child = this.spawnFn(plan.executable, plan.args, { cwd: plan.cwd, env: plan.env, stdio: 'ignore', windowsHide: false, detached: false });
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

    this.log.info('Game launched', { game: req.gameId, instance: instanceName, chapter, pid: child.pid, args: plan.args, cwd: plan.cwd, saveMode, usesSwap });
    this.emit();
    return { ...info };
  }

  private async startViaSteam(req: LaunchRequest): Promise<RunningProcess> {
    if (req.instanceId !== 'vanilla') {
      throw new UnderuneError('INVALID_INPUT', 'Only the original (Vanilla) game can be started through Steam.', { hint: 'Instances are started directly by Underune.' });
    }
    const def = GAMES[req.gameId];
    this.games.requireInstalled(req.gameId);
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
      const pids = await this.probe.findByImageName(def.windows.executable);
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
    const exe = GAMES[journal.gameId].windows.executable;
    const tryRestore = async (): Promise<boolean> => {
      if ((await this.probe.findByImageName(exe)).length > 0) return false;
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
