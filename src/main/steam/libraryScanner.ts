/**
 * Reads Steam library folders and app manifests.
 *
 * - A *library folder* is a place where Steam installs games (you can have
 *   several, on different drives). The list lives in
 *   <Steam>/steamapps/libraryfolders.vdf (newer clients) and/or
 *   <Steam>/config/libraryfolders.vdf.
 * - Every installed game has a manifest <library>/steamapps/appmanifest_<appid>.acf
 *   which names its folder ("installdir") under <library>/steamapps/common/.
 *
 * Nothing here decides whether a game is *really* installed - the verifier
 * checks the actual files afterwards.
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import type { SteamLibraryInfo } from '@shared/types';
import { parseVdf, vdfObject, vdfString, type VdfObject } from './vdf';

export interface SteamAppManifest {
  appId: number;
  name: string;
  installDir: string;
  gamePath: string;
  buildId: string | null;
  stateFlags: number;
  fullyInstalled: boolean;
  lastUpdated: string | null;
  sizeOnDisk: number | null;
  manifestPath: string;
  libraryPath: string;
}

export interface LibraryScanResult {
  libraries: SteamLibraryInfo[];
  manifests: Map<number, SteamAppManifest>;
  /** App IDs that libraryfolders.vdf lists but that have no readable manifest. */
  listedWithoutManifest: Map<number, string>;
  warnings: string[];
}

/** Steam EAppState flag meaning "fully installed". */
export const STATE_FULLY_INSTALLED = 4;

async function readVdfFile(path: string): Promise<VdfObject> {
  return parseVdf(await readFile(path, 'utf8'));
}

/**
 * Parses libraryfolders.vdf in both known formats:
 *  new:  "libraryfolders" { "0" { "path" "C:\\Steam" "apps" { "391540" "1234" } } }
 *  old:  "LibraryFolders" { "TimeNextStatsReport" "..." "1" "D:\\SteamLibrary" }
 */
export function parseLibraryFolders(doc: VdfObject): { path: string; label: string; appIds: number[] }[] {
  const root = vdfObject(doc, 'libraryfolders') ?? vdfObject(doc, 'LibraryFolders') ?? {};
  const out: { path: string; label: string; appIds: number[] }[] = [];
  for (const [key, value] of Object.entries(root)) {
    if (!/^\d+$/.test(key)) continue;
    if (typeof value === 'string') {
      out.push({ path: value, label: '', appIds: [] });
    } else {
      const path = vdfString(value, 'path');
      if (!path) continue;
      const apps = vdfObject(value, 'apps') ?? {};
      out.push({
        path,
        label: vdfString(value, 'label') ?? '',
        appIds: Object.keys(apps).filter((k) => /^\d+$/.test(k)).map(Number)
      });
    }
  }
  return out;
}

export function parseAppManifest(doc: VdfObject, manifestPath: string, libraryPath: string): SteamAppManifest | null {
  const state = vdfObject(doc, 'AppState');
  if (!state) return null;
  const appId = Number(vdfString(state, 'appid'));
  const installDir = vdfString(state, 'installdir');
  if (!Number.isInteger(appId) || appId <= 0 || !installDir) return null;
  const flags = Number(vdfString(state, 'StateFlags') ?? '0');
  const lastUpdated = Number(vdfString(state, 'LastUpdated') ?? '0');
  const size = Number(vdfString(state, 'SizeOnDisk') ?? 'NaN');
  return {
    appId,
    name: vdfString(state, 'name') ?? '',
    installDir,
    gamePath: join(libraryPath, 'steamapps', 'common', installDir),
    buildId: vdfString(state, 'buildid') ?? null,
    stateFlags: Number.isFinite(flags) ? flags : 0,
    fullyInstalled: Number.isFinite(flags) && (flags & STATE_FULLY_INSTALLED) !== 0,
    lastUpdated: lastUpdated > 0 ? new Date(lastUpdated * 1000).toISOString() : null,
    sizeOnDisk: Number.isFinite(size) ? size : null,
    manifestPath,
    libraryPath
  };
}

const keyOf = (p: string): string => normalize(p).replace(/[\\/]+$/, '').toLowerCase();

export async function scanSteamLibraries(steamRoot: string, appIds: number[]): Promise<LibraryScanResult> {
  const warnings: string[] = [];
  const entries: { path: string; label: string; appIds: number[] }[] = [];
  const candidates = [join(steamRoot, 'steamapps', 'libraryfolders.vdf'), join(steamRoot, 'config', 'libraryfolders.vdf')];
  let readAny = false;
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      entries.push(...parseLibraryFolders(await readVdfFile(file)));
      readAny = true;
    } catch (err) {
      warnings.push(`Steam library list could not be read (${file}): ${(err as Error).message}`);
    }
  }
  if (!readAny) warnings.push('No readable libraryfolders.vdf was found; only the main Steam folder was scanned.');

  // The Steam root is always a library, even if the file forgot to say so.
  entries.unshift({ path: steamRoot, label: '', appIds: [] });

  const libraries = new Map<string, SteamLibraryInfo>();
  for (const e of entries) {
    const k = keyOf(e.path);
    const existing = libraries.get(k);
    if (existing) {
      existing.appIds = [...new Set([...existing.appIds, ...e.appIds])];
      if (!existing.label && e.label) existing.label = e.label;
    } else {
      libraries.set(k, { path: normalize(e.path), label: e.label, appIds: [...e.appIds], exists: existsSync(join(e.path, 'steamapps')) });
    }
  }

  const manifests = new Map<number, SteamAppManifest>();
  const listedWithoutManifest = new Map<number, string>();
  for (const lib of libraries.values()) {
    if (!lib.exists) {
      if (lib.appIds.some((id) => appIds.includes(id)))
        warnings.push(`Library folder ${lib.path} is listed by Steam but is not reachable (drive disconnected?).`);
      continue;
    }
    for (const appId of appIds) {
      const manifestPath = join(lib.path, 'steamapps', `appmanifest_${appId}.acf`);
      if (!existsSync(manifestPath)) {
        if (lib.appIds.includes(appId) && !manifests.has(appId)) listedWithoutManifest.set(appId, lib.path);
        continue;
      }
      try {
        const m = parseAppManifest(await readVdfFile(manifestPath), manifestPath, lib.path);
        if (!m) {
          warnings.push(`Manifest ${manifestPath} is incomplete and was ignored.`);
          continue;
        }
        const previous = manifests.get(appId);
        // Prefer a fully installed copy whose folder exists.
        const better = !previous || (!previous.fullyInstalled && m.fullyInstalled) || (!existsSync(previous.gamePath) && existsSync(m.gamePath));
        if (better) manifests.set(appId, m);
        listedWithoutManifest.delete(appId);
      } catch (err) {
        warnings.push(`Manifest ${manifestPath} is damaged: ${(err as Error).message}`);
        if (!manifests.has(appId)) listedWithoutManifest.set(appId, lib.path);
      }
    }
  }
  return { libraries: [...libraries.values()], manifests, listedWithoutManifest, warnings };
}
/* Made by Crumbs + 21kid */
