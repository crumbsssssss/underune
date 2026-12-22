/**
 * Verifies that a folder really contains a working copy of a game.
 *
 * "A folder exists" is never enough. For each game we check:
 *  1. the folder exists and is a directory;
 *  2. the executable and data file exist (Windows, macOS or Linux build,
 *     see layout.ts);
 *  3. data.win is a GameMaker file whose internal name matches the game;
 *  4. (Deltarune) each chapterN_windows folder has a readable data.win;
 *  5. (manual paths only) the folder is the right edition - the demo only
 *     ships chapters 1-2, so a folder with chapter 3+ is the full game.
 * The result is one of the InstallStatus values plus human-readable problems.
 */
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { CHAPTER_FOLDER_PATTERN, KNOWN_CHAPTER_TITLES, type GameDefinition } from '@shared/games';
import type { ChapterInfo, GameVersionInfo, InstallStatus } from '@shared/types';
import { isDirectory, isFile } from '../core/fsx';
import { detectDisplayVersion, readGameMakerInfo } from './gamemaker';
import { chapterDataFile, dataPath as layoutDataPath, detectLayout } from './layout';

export interface VerifyResult {
  status: InstallStatus;
  executable: string | null;
  problems: string[];
  version: Omit<GameVersionInfo, 'steamBuildId' | 'dataSha256'>;
  chapters: ChapterInfo[];
}

interface VerifyOptions {
  /** True when the user picked the folder by hand (enables edition checks). */
  manual: boolean;
}

const emptyVersion = (): VerifyResult['version'] => ({ displayVersion: null, dataBuiltAt: null, bytecodeVersion: null });

export async function verifyInstallation(def: GameDefinition, dir: string | null, opts: VerifyOptions): Promise<VerifyResult> {
  const fail = (status: InstallStatus, problem: string): VerifyResult => ({
    status,
    executable: null,
    problems: [problem],
    version: emptyVersion(),
    chapters: []
  });

  if (!dir) return fail('not-installed', def.missingMessage);
  if (!(await isDirectory(dir))) return fail('invalid-path', `The folder "${dir}" does not exist or is not a folder.`);

  const layout = await detectLayout(dir, def);
  if (!layout) {
    return fail(
      'invalid-path',
      `This folder does not contain ${def.title} (no ${def.windows.executable} + ${def.windows.dataFile}, ${def.gameMakerName}.app or Linux runner + assets/game.unx was found).`
    );
  }
  const exePath = layout.executable;
  const dataPath = layoutDataPath(layout);
  const [hasExe, hasData] = await Promise.all([isFile(exePath), isFile(dataPath)]);
  const problems: string[] = [];
  if (!hasExe) problems.push(`${basename(exePath)} is missing from the game folder.`);
  if (!hasData) problems.push(`${layout.dataFile} is missing from the game folder.`);
  if (problems.length) return { ...fail('files-missing', problems[0]), problems };

  let rootStrings: string[] | null = null;
  const version = emptyVersion();
  try {
    const info = await readGameMakerInfo(dataPath, { strings: true });
    if (info.gen8.name.toUpperCase() !== def.gameMakerName) {
      return fail('invalid-path', `This folder contains a different GameMaker game ("${info.gen8.name}"), not ${def.title}.`);
    }
    rootStrings = info.strings;
    version.bytecodeVersion = info.gen8.bytecodeVersion;
    version.dataBuiltAt = info.gen8.builtAt;
    version.displayVersion = detectDisplayVersion(info.strings);
  } catch (err) {
    return fail('files-missing', `${layout.dataFile} could not be read: ${(err as Error).message}. Verify the game files through Steam.`);
  }

  let chapters: ChapterScan[] = [];
  if (def.hasChapters) {
    chapters = await detectChapters(layout.dataDir, rootStrings);
    const playable = chapters.filter((c) => c.available);
    if (playable.length === 0) {
      return { status: 'files-missing', executable: exePath, problems: [`No playable chapter folders were found (chapterN_windows/${layout.dataFile}).`], version, chapters };
    }
    // The installed version is the newest version text found in any chapter.
    const versions = playable.map((c) => c.versionText).filter((v): v is string => !!v);
    if (versions.length) version.displayVersion = versions.sort((a, b) => Number(b) - Number(a))[0];
    const highest = Math.max(...playable.map((c) => c.number));
    if (opts.manual && def.edition === 'full' && highest <= 2) {
      problems.push('This folder only contains chapters 1-2, which matches the Deltarune Demo. If it is the demo, select it under "Deltarune Demo" instead.');
    }
    if (opts.manual && def.edition === 'demo' && highest >= 3) {
      problems.push('This folder contains chapter 3 or later, which matches the full game. Select it under "Deltarune" instead.');
    }
    for (const c of chapters) if (!c.available && c.reason) problems.push(`Chapter ${c.number}: ${c.reason}`);
  }

  const editionMismatch = problems.some((p) => p.includes('matches the'));
  return {
    status: editionMismatch ? 'needs-verification' : 'installed',
    executable: exePath,
    problems,
    version,
    chapters: chapters.map(({ versionText: _v, ...c }) => c)
  };
}

type ChapterScan = ChapterInfo & { versionText: string | null };

export async function detectChapters(dir: string, rootStrings: string[] | null): Promise<ChapterScan[]> {
  let names: string[] = [];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const found: ChapterScan[] = [];
  for (const name of names) {
    const m = name.match(CHAPTER_FOLDER_PATTERN);
    if (!m) continue;
    const full = join(dir, name);
    try {
      if (!(await stat(full)).isDirectory()) continue;
    } catch {
      continue;
    }
    const number = Number(m[1]);
    const knownTitle = KNOWN_CHAPTER_TITLES[number];
    // A title is only shown when the installed chapter-select data contains it.
    const title = knownTitle && rootStrings?.includes(knownTitle) ? knownTitle : null;
    const chapter: ChapterScan = {
      number,
      title,
      folder: name,
      available: false,
      reason: null,
      displayName: null,
      dataBuiltAt: null,
      versionText: null
    };
    const dataName = await chapterDataFile(full);
    if (!dataName) {
      chapter.reason = 'No data file (data.win, game.ios or game.unx) is in this chapter folder.';
    } else {
      try {
        const info = await readGameMakerInfo(join(full, dataName), { strings: true });
        chapter.displayName = info.gen8.displayName || null;
        chapter.dataBuiltAt = info.gen8.builtAt;
        chapter.versionText = detectDisplayVersion(info.strings);
        chapter.available = true;
      } catch (err) {
        chapter.reason = `${dataName} could not be read (${(err as Error).message}).`;
      }
    }
    found.push(chapter);
  }
  return found.sort((a, b) => a.number - b.number);
}
/* Made by Crumbs + 21kid */
