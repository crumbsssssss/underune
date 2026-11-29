/**
 * Game artwork from the user's own Steam client cache.
 *
 * Steam downloads store artwork for games you own into
 *   <Steam>/appcache/librarycache/<appid>/library_hero.jpg, logo.png, library_600x900.jpg
 * (older clients used flat names like <appid>_library_hero.jpg).
 * Underune only *displays* these local files; it never bundles or
 * redistributes game artwork.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface SteamArtworkFiles {
  hero: string | null;
  logo: string | null;
  portrait: string | null;
}

function findIn(dir: string, name: string): string | null {
  const direct = join(dir, name);
  if (existsSync(direct)) return direct;
  // Newer clients sometimes place files in hashed sub-folders.
  try {
    for (const sub of readdirSync(dir)) {
      const p = join(dir, sub);
      if (statSync(p).isDirectory() && existsSync(join(p, name))) return join(p, name);
    }
  } catch {
    /* folder missing */
  }
  return null;
}

export function findSteamArtwork(steamRoot: string | null, appId: number): SteamArtworkFiles {
  if (!steamRoot) return { hero: null, logo: null, portrait: null };
  const cache = join(steamRoot, 'appcache', 'librarycache');
  const appDir = join(cache, String(appId));
  const flat = (name: string): string | null => {
    const p = join(cache, `${appId}_${name}`);
    return existsSync(p) ? p : null;
  };
  return {
    hero: findIn(appDir, 'library_hero.jpg') ?? flat('library_hero.jpg'),
    logo: findIn(appDir, 'logo.png') ?? flat('logo.png'),
    portrait: findIn(appDir, 'library_600x900.jpg') ?? flat('library_600x900.jpg')
  };
}
/* Made by Crumbs + 21kid */
