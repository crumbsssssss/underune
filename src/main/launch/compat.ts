/**
 * Running the Windows build of a game on Linux / macOS, and where each build
 * keeps its saves.
 *
 * Linux: Steam installs Deltarune (Windows-only) - and Undertale when Proton
 * is forced - as the Windows build. Underune runs that build with the same
 * Proton that Steam uses ("proton run <exe>"), inside the game's own Proton
 * prefix (steamapps/compatdata/<appid>), so saves land where Steam's copy
 * keeps them. When no Proton is installed, Wine from PATH is used.
 * macOS: Wine (or CrossOver's wine) from PATH / Homebrew.
 */
import { readdirSync, statSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { delimiter, join } from 'node:path';
import type { GameDefinition } from '@shared/games';
import type { LayoutKind } from '../games/layout';

export interface CompatRunner {
  kind: 'proton' | 'wine';
  /** Program to start ("…/Proton 9.0/proton" or "…/wine"). */
  program: string;
  label: string;
}

const isFileSync = (p: string): boolean => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const listDirs = (p: string): string[] => {
  try {
    return readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name);
  } catch {
    return [];
  }
};

/** Ranks Proton builds: the newest numbered Valve release first, then Experimental, then custom builds (GE etc.). */
function protonRank(name: string, official: boolean): number {
  const m = name.match(/^Proton (\d+)(?:\.(\d+))?/i);
  if (official && m) return 10_000 + Number(m[1]) * 100 + Number(m[2] ?? 0);
  if (official && /experimental/i.test(name)) return 5_000;
  return official ? 1_000 : 2_000 + (Number(name.match(/(\d+)/)?.[1] ?? 0) % 1000);
}

export function findProtons(steamRoot: string | null, libraries: string[]): CompatRunner[] {
  const found: { runner: CompatRunner; rank: number }[] = [];
  const seen = new Set<string>();
  const add = (dir: string, name: string, official: boolean) => {
    const program = join(dir, name, 'proton');
    if (seen.has(program) || !isFileSync(program)) return;
    seen.add(program);
    found.push({ runner: { kind: 'proton', program, label: name }, rank: protonRank(name, official) });
  };
  for (const lib of [steamRoot, ...libraries].filter((l): l is string => !!l)) {
    const common = join(lib, 'steamapps', 'common');
    for (const name of listDirs(common)) if (/^proton/i.test(name)) add(common, name, true);
  }
  if (steamRoot) {
    const custom = join(steamRoot, 'compatibilitytools.d');
    for (const name of listDirs(custom)) add(custom, name, false);
  }
  return found.sort((a, b) => b.rank - a.rank).map((f) => f.runner);
}

export function findWine(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): CompatRunner | null {
  const dirs = (env.PATH ?? '').split(delimiter).filter(Boolean);
  if (platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/Applications/Wine Stable.app/Contents/Resources/wine/bin');
  for (const dir of dirs) {
    for (const name of ['wine', 'wine64']) {
      const p = join(dir, name);
      if (isFileSync(p)) return { kind: 'wine', program: p, label: 'Wine' };
    }
  }
  return null;
}

export function findCompatRunner(opts: { platform: NodeJS.Platform; steamRoot: string | null; libraries: string[]; env?: NodeJS.ProcessEnv }): CompatRunner | null {
  if (opts.platform === 'win32') return null;
  if (opts.platform === 'linux') {
    const proton = findProtons(opts.steamRoot, opts.libraries)[0];
    if (proton) return proton;
  }
  return findWine(opts.env, opts.platform);
}

/** Steam's per-game Proton prefix folder. */
export const compatDataDir = (library: string, appId: number): string => join(library, 'steamapps', 'compatdata', String(appId));

export interface SaveLocationInput {
  def: GameDefinition;
  layout: LayoutKind;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  /** For Windows builds on Linux / macOS: how they are run. */
  runner: CompatRunner | null;
  /** Proton prefix (compatdata/<appid>) when runner is Proton. */
  compatData: string | null;
  home?: string;
}

/**
 * The folder the game itself writes its saves to (the folder Underune swaps
 * for instances with separate saves). Windows builds use
 * %LOCALAPPDATA%\<name>, also inside a Proton / Wine prefix; the macOS build
 * uses ~/Library/Application Support/com.tobyfox.<name>; Undertale's Linux
 * build uses ~/.config/<NAME>.
 */
export function liveSaveDir(i: SaveLocationInput): string {
  const home = i.home ?? homedir();
  const name = i.def.saveFolderName;
  if (i.layout === 'mac') return join(home, 'Library', 'Application Support', `com.tobyfox.${name.toLowerCase()}`);
  if (i.layout === 'linux') return join(i.env.XDG_CONFIG_HOME || join(home, '.config'), name);
  if (i.platform === 'win32') return join(i.env.LOCALAPPDATA ?? join(i.env.USERPROFILE ?? home, 'AppData', 'Local'), name);
  if (i.runner?.kind === 'proton' && i.compatData) return join(i.compatData, 'pfx', 'drive_c', 'users', 'steamuser', 'AppData', 'Local', name);
  const prefix = i.env.WINEPREFIX || join(home, '.wine');
  let user = 'user';
  try {
    user = userInfo().username;
  } catch {
    /* keep default */
  }
  return join(prefix, 'drive_c', 'users', user, 'AppData', 'Local', name);
}
/* Made by Crumbs + 21kid */
