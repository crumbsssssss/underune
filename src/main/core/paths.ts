/**
 * Where Underune keeps its data.
 *
 * By default this is Electron's userData folder (%APPDATA%\Underune on
 * Windows). Tests and portable setups can point it elsewhere with the
 * UNDERUNE_DATA_DIR environment variable. Nothing in here touches the
 * user's Steam folders - those are only ever read.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface AppPaths {
  root: string;
  database: string;
  logs: string;
  instances: string;
  modStore: string;
  downloads: string;
  backups: string;
  cache: string;
  artwork: string;
  temp: string;
  saveVault: string;
}

export function createPaths(root: string, downloadsOverride?: string | null): AppPaths {
  const paths: AppPaths = {
    root,
    database: join(root, 'underune.db'),
    logs: join(root, 'logs'),
    instances: join(root, 'instances'),
    modStore: join(root, 'mods'),
    downloads: downloadsOverride || join(root, 'downloads'),
    backups: join(root, 'backups'),
    cache: join(root, 'cache'),
    artwork: join(root, 'artwork'),
    temp: join(root, 'temp'),
    saveVault: join(root, 'save-vault')
  };
  for (const [key, dir] of Object.entries(paths)) {
    if (key !== 'database') mkdirSync(dir, { recursive: true });
  }
  return paths;
}

export const instanceDir = (paths: AppPaths, id: string): string => join(paths.instances, id);
export const instanceGameDir = (paths: AppPaths, id: string): string => join(paths.instances, id, 'game');
export const instanceSavesDir = (paths: AppPaths, id: string): string => join(paths.instances, id, 'saves');
export const instanceBackupDir = (paths: AppPaths, id: string): string => join(paths.backups, id);
/* Made by Crumbs + 21kid */
