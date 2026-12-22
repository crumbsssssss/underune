/**
 * Where a game's program and data live inside an install folder.
 *
 * The same GameMaker game ships in three shapes:
 *  - windows  UNDERTALE.exe + data.win (also what Steam installs on Linux
 *             and macOS when the game runs through Proton / Wine).
 *  - mac      UNDERTALE.app/Contents/MacOS/<runner> + Contents/Resources/game.ios
 *  - linux    a native runner next to assets/game.unx (Undertale's Linux build).
 * data.win, game.ios and game.unx are the same GameMaker "FORM" file format,
 * so the verifier and version detection work on all three.
 *
 * Deltarune's chapter folders are "chapterN_windows" on Windows; other
 * builds may use another suffix, so any chapterN_<platform> folder is
 * accepted and its data file is looked up by every known name.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { GameDefinition } from '@shared/games';
import { isDirectory, isFile } from '../core/fsx';

export type LayoutKind = 'windows' | 'mac' | 'linux';

export interface GameLayout {
  kind: LayoutKind;
  /** Install folder the layout was found in. */
  root: string;
  /** Folder that holds the main data file and the chapter folders. */
  dataDir: string;
  /** File name of the main data file (data.win / game.ios / game.unx). */
  dataFile: string;
  /** Absolute path of the program that runs the game. */
  executable: string;
}

export const DATA_FILE_NAMES = ['data.win', 'game.ios', 'game.unx'] as const;
export const isGameDataFileName = (name: string): boolean => (DATA_FILE_NAMES as readonly string[]).includes(name.toLowerCase());

/** The main data file of a layout. */
export const dataPath = (l: GameLayout): string => join(l.dataDir, l.dataFile);

/** Which layout this computer can run without help (Proton / Wine). */
export const nativeLayoutKind = (platform: NodeJS.Platform = process.platform): LayoutKind =>
  platform === 'win32' ? 'windows' : platform === 'darwin' ? 'mac' : 'linux';

async function windowsLayout(dir: string, def: GameDefinition): Promise<GameLayout | null> {
  const exe = join(dir, def.windows.executable);
  const data = join(dir, def.windows.dataFile);
  const [hasExe, hasData] = await Promise.all([isFile(exe), isFile(data)]);
  if (!hasExe && !hasData) return null;
  return { kind: 'windows', root: dir, dataDir: dir, dataFile: def.windows.dataFile, executable: exe };
}

/** CFBundleExecutable from Info.plist (XML plists only; binary plists fall back to listing Contents/MacOS). */
async function bundleExecutable(app: string): Promise<string | null> {
  try {
    const plist = await readFile(join(app, 'Contents', 'Info.plist'), 'utf8');
    const m = plist.match(/<key>\s*CFBundleExecutable\s*<\/key>\s*<string>([^<]+)<\/string>/);
    if (m && (await isFile(join(app, 'Contents', 'MacOS', m[1].trim())))) return join(app, 'Contents', 'MacOS', m[1].trim());
  } catch {
    /* fall through */
  }
  try {
    for (const name of (await readdir(join(app, 'Contents', 'MacOS'))).sort()) {
      if (await isFile(join(app, 'Contents', 'MacOS', name))) return join(app, 'Contents', 'MacOS', name);
    }
  } catch {
    /* no MacOS folder */
  }
  return null;
}

async function macLayout(dir: string, def: GameDefinition): Promise<GameLayout | null> {
  let apps: string[] = [];
  if (dir.toLowerCase().endsWith('.app')) apps = [dir];
  else {
    try {
      apps = (await readdir(dir)).filter((n) => n.toLowerCase().endsWith('.app')).map((n) => join(dir, n));
    } catch {
      return null;
    }
    // Prefer the bundle named after the game ("DELTARUNE.app").
    apps.sort((a, b) => Number(basename(b).toUpperCase().startsWith(def.gameMakerName)) - Number(basename(a).toUpperCase().startsWith(def.gameMakerName)));
  }
  for (const app of apps) {
    const resources = join(app, 'Contents', 'Resources');
    if (!(await isFile(join(resources, 'game.ios')))) continue;
    const executable = await bundleExecutable(app);
    if (executable) return { kind: 'mac', root: dir, dataDir: resources, dataFile: 'game.ios', executable };
  }
  return null;
}

async function linuxLayout(dir: string, def: GameDefinition): Promise<GameLayout | null> {
  const assets = join(dir, 'assets');
  if (!(await isFile(join(assets, 'game.unx')))) return null;
  const preferred = ['runner', def.gameMakerName, def.gameMakerName.toLowerCase(), def.title];
  for (const name of preferred) {
    if (await isFile(join(dir, name))) return { kind: 'linux', root: dir, dataDir: assets, dataFile: 'game.unx', executable: join(dir, name) };
  }
  // Otherwise the only executable file in the folder (not a library or text file).
  try {
    for (const name of (await readdir(dir)).sort()) {
      if (/\.(so(\.\d+)*|txt|md|sh|png|ico|json)$/i.test(name)) continue;
      const st = await stat(join(dir, name));
      if (st.isFile() && st.mode & 0o111) return { kind: 'linux', root: dir, dataDir: assets, dataFile: 'game.unx', executable: join(dir, name) };
    }
  } catch {
    /* unreadable */
  }
  return null;
}

/**
 * Finds the game's layout in `dir`. The layout this computer runs natively is
 * preferred (a folder could hold more than one build); the Windows build is
 * the fallback because Steam installs it on Linux and macOS for Proton/Wine.
 * Returns null when no layout is recognised.
 */
export async function detectLayout(dir: string, def: GameDefinition, platform: NodeJS.Platform = process.platform): Promise<GameLayout | null> {
  if (!(await isDirectory(dir))) return null;
  const order: LayoutKind[] = platform === 'darwin' ? ['mac', 'windows', 'linux'] : platform === 'win32' ? ['windows', 'mac', 'linux'] : ['linux', 'windows', 'mac'];
  for (const kind of order) {
    const found = kind === 'windows' ? await windowsLayout(dir, def) : kind === 'mac' ? await macLayout(dir, def) : await linuxLayout(dir, def);
    if (found) return found;
  }
  return null;
}

/** The data file inside a chapter folder, whatever its platform name. */
export async function chapterDataFile(chapterDir: string): Promise<string | null> {
  for (const name of DATA_FILE_NAMES) if (await isFile(join(chapterDir, name))) return name;
  return null;
}
/* Made by Crumbs + 21kid */
