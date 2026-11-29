/**
 * Finds the Steam client's installation folder ("Steam root").
 *
 * Windows: Steam records its location in the registry. We read it with the
 * built-in reg.exe tool (no native modules) and also try the usual default
 * folders. macOS / Linux: Steam lives in well-known per-user folders
 * (including the Flatpak and Snap variants on Linux).
 *
 * A candidate only counts when it actually contains a "steamapps" folder or
 * a "config/libraryfolders.vdf" file - a registry value alone is not proof.
 */
import { execFile } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, normalize } from 'node:path';

export interface SteamRootCandidate {
  path: string;
  source: string;
}

export interface SteamLocatorEnv {
  platform: NodeJS.Platform;
  home: string;
  /** Explicit override (tests / portable setups): UNDERUNE_STEAM_ROOT. */
  overrideRoot: string | null;
  /** Reads one registry value; returns null when missing. */
  regQuery: (key: string, valueName: string) => Promise<string | null>;
  exists: (p: string) => boolean;
}

export function regQueryWindows(key: string, valueName: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('reg.exe', ['query', key, '/v', valueName], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      // Output line looks like:  "    SteamPath    REG_SZ    c:/program files (x86)/steam"
      const line = stdout.split(/\r?\n/).find((l) => l.trim().toLowerCase().startsWith(valueName.toLowerCase()));
      const m = line?.match(/REG_(?:SZ|EXPAND_SZ)\s+(.*)$/i);
      resolve(m ? m[1].trim() : null);
    });
  });
}

export function defaultLocatorEnv(): SteamLocatorEnv {
  const disableRegistry = process.env.UNDERUNE_DISABLE_REGISTRY === '1';
  return {
    platform: process.platform,
    home: homedir(),
    overrideRoot: process.env.UNDERUNE_STEAM_ROOT || null,
    regQuery: disableRegistry ? async () => null : regQueryWindows,
    exists: existsSync
  };
}

/**
 * A bare "steamapps" folder is NOT enough: old Steam folders often leave one
 * behind (verified on a real machine where Steam was moved to a sub-folder).
 * A real Steam root has a library list, the client executable or its config.
 */
export function looksLikeSteamRoot(p: string, exists: (p: string) => boolean): boolean {
  return (
    exists(join(p, 'steamapps', 'libraryfolders.vdf')) ||
    exists(join(p, 'config', 'libraryfolders.vdf')) ||
    exists(join(p, 'config', 'config.vdf')) ||
    exists(join(p, 'steam.exe')) ||
    exists(join(p, 'steam.sh'))
  );
}

function canonical(p: string, platform: NodeJS.Platform): string {
  let out = normalize(p);
  try {
    if (statSync(out).isDirectory()) out = realpathSync.native(out);
  } catch {
    /* keep normalized */
  }
  out = out.replace(/[\\/]+$/, '');
  return platform === 'win32' ? out.toLowerCase() : out;
}

export async function findSteamRoots(env: SteamLocatorEnv = defaultLocatorEnv()): Promise<SteamRootCandidate[]> {
  const raw: SteamRootCandidate[] = [];
  if (env.overrideRoot) raw.push({ path: env.overrideRoot, source: 'UNDERUNE_STEAM_ROOT' });

  if (env.platform === 'win32' && !env.overrideRoot) {
    const reg: [string, string][] = [
      ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
      ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
      ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath']
    ];
    for (const [key, name] of reg) {
      const value = await env.regQuery(key, name);
      if (value) raw.push({ path: value.replace(/\//g, '\\'), source: `registry ${key}\\${name}` });
    }
    raw.push({ path: 'C:\\Program Files (x86)\\Steam', source: 'default location' });
    raw.push({ path: 'C:\\Program Files\\Steam', source: 'default location' });
  } else if (env.platform === 'darwin' && !env.overrideRoot) {
    raw.push({ path: join(env.home, 'Library', 'Application Support', 'Steam'), source: 'default location' });
  } else if (!env.overrideRoot) {
    raw.push(
      { path: join(env.home, '.steam', 'steam'), source: 'default location' },
      { path: join(env.home, '.local', 'share', 'Steam'), source: 'default location' },
      { path: join(env.home, '.steam', 'root'), source: 'default location' },
      { path: join(env.home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'), source: 'Flatpak' },
      { path: join(env.home, 'snap', 'steam', 'common', '.local', 'share', 'Steam'), source: 'Snap' }
    );
  }

  const seen = new Set<string>();
  const result: SteamRootCandidate[] = [];
  for (const c of raw) {
    if (!looksLikeSteamRoot(c.path, env.exists)) continue;
    const key = canonical(c.path, env.platform);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ path: trueCase(c.path), source: c.source });
  }
  return result;
}

/**
 * Steam stores its path in lower case in the registry ("c:/program files (x86)/steam").
 * realpath returns the folder's real spelling so the UI shows the path as it really is.
 */
function trueCase(p: string): string {
  try {
    return realpathSync.native(normalize(p));
  } catch {
    return normalize(p);
  }
}
/* Made by Crumbs + 21kid */
