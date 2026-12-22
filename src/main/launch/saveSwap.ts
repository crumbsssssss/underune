/**
 * Separate saves for Undertale instances ("save swap").
 *
 * Why this exists: Undertale's GameMaker 1.4 runner always saves to
 * %LOCALAPPDATA%\UNDERTALE and ignores environment overrides (verified on a
 * real install). To give an instance its own saves, Underune temporarily
 * renames the real save folder aside, puts the instance's saves in place,
 * and reverses this when the game exits.
 *
 * Crash safety: every step is recorded in a journal file *before* it
 * happens, and `restore()` can finish the job from any intermediate state.
 * The user's real save folder is only ever renamed (never copied over or
 * deleted), and it is restored on the next start-up if Underune crashes.
 */
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { UnderuneError } from '@shared/errors';
import type { GameId } from '@shared/games';
import type { Logger } from '../core/logger';
import { copyTree, ensureDir, pathExists, removeTree, renameWithRetry, writeFileAtomic, nowIso } from '../core/fsx';

export interface SwapJournal {
  state: 'activating' | 'active' | 'restoring';
  gameId: GameId;
  saveFolderName: string;
  liveDir: string;
  heldDir: string;
  heldExisted: boolean;
  instanceId: string;
  instanceName: string;
  instanceSavesDir: string;
  startedAt: string;
  /** Names of the game's processes (Underune restores saves once none is running). */
  processNames?: string[];
}

export class SaveSwap {
  constructor(
    private readonly journalFile: string,
    private readonly localAppData: string,
    private readonly log: Logger
  ) {}

  current(): SwapJournal | null {
    try {
      return JSON.parse(readFileSync(this.journalFile, 'utf8')) as SwapJournal;
    } catch {
      return null;
    }
  }

  private async write(j: SwapJournal): Promise<void> {
    await writeFileAtomic(this.journalFile, JSON.stringify(j, null, 2));
  }

  liveFolder(saveFolderName: string): string {
    return join(this.localAppData, saveFolderName);
  }

  /** `liveDir` is the folder the game saves to; it defaults to %LOCALAPPDATA%\<saveFolderName> (Windows). */
  async activate(p: { gameId: GameId; saveFolderName: string; instanceId: string; instanceName: string; instanceSavesDir: string; liveDir?: string; processNames?: string[] }): Promise<void> {
    const existing = this.current();
    if (existing) {
      throw new UnderuneError('SAVE_CONFLICT', `Saves for "${existing.instanceName}" are still swapped in. Close that game first.`, {
        hint: 'If the game is already closed, restart Underune - it restores your normal saves automatically.'
      });
    }
    const live = p.liveDir ?? this.liveFolder(p.saveFolderName);
    const held = `${live}.underune-held`;
    if (await pathExists(held)) {
      throw new UnderuneError('SAVE_CONFLICT', 'A set-aside save folder from an earlier session already exists, so Underune will not swap saves.', {
        hint: `Check ${held} - it contains saves that were set aside. Rename it back to ${p.saveFolderName} if it holds your normal saves.`
      });
    }
    const journal: SwapJournal = {
      state: 'activating',
      gameId: p.gameId,
      saveFolderName: p.saveFolderName,
      liveDir: live,
      heldDir: held,
      heldExisted: await pathExists(live),
      instanceId: p.instanceId,
      instanceName: p.instanceName,
      instanceSavesDir: p.instanceSavesDir,
      startedAt: nowIso(),
      processNames: p.processNames
    };
    await this.write(journal);
    await ensureDir(dirname(live));
    if (journal.heldExisted) await renameWithRetry(live, held);
    const instanceCopy = join(p.instanceSavesDir, p.saveFolderName);
    if (await pathExists(instanceCopy)) await copyTree(instanceCopy, live);
    else await ensureDir(live);
    journal.state = 'active';
    await this.write(journal);
    this.log.info('Save swap active', { instance: p.instanceName, heldExisted: journal.heldExisted });
  }

  /** Puts the user's normal saves back. Safe to call repeatedly and after crashes. */
  async restore(): Promise<'restored' | 'nothing'> {
    const j = this.current();
    if (!j) return 'nothing';

    if (j.state === 'activating') {
      // Crashed while setting up: the instance's own saves were never played.
      if (j.heldExisted) {
        if (await pathExists(j.heldDir)) {
          await removeTree(j.liveDir);
          await renameWithRetry(j.heldDir, j.liveDir);
        }
        // else: the rename never happened, live is still the user's real folder.
      } else {
        await removeTree(j.liveDir);
      }
      rmSync(this.journalFile, { force: true });
      this.log.warn('Recovered an interrupted save swap (setup phase)', { instance: j.instanceName });
      return 'restored';
    }

    if (j.state === 'active') {
      j.state = 'restoring';
      await this.write(j);
    }

    // 1. Keep the instance's progress: live -> <instance saves>/<name>
    const target = join(j.instanceSavesDir, j.saveFolderName);
    const incoming = `${target}.incoming`;
    if (await pathExists(j.liveDir)) {
      await removeTree(incoming);
      await copyTree(j.liveDir, incoming);
      await removeTree(target);
      await renameWithRetry(incoming, target);
    } else if ((await pathExists(incoming)) && !(await pathExists(target))) {
      await renameWithRetry(incoming, target);
    }
    // 2. Remove the instance copy from the live location.
    await removeTree(j.liveDir);
    // 3. Put the user's normal saves back.
    if (j.heldExisted && (await pathExists(j.heldDir))) await renameWithRetry(j.heldDir, j.liveDir);
    rmSync(this.journalFile, { force: true });
    this.log.info('Normal saves restored after instance session', { instance: j.instanceName });
    return 'restored';
  }
}
/* Made by Crumbs + 21kid */
