/**
 * Disk usage of everything Underune stores, for Settings -> Storage, plus
 * cache/temp cleanup and a diagnostics export for bug reports.
 */
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import type { StorageUsage } from '@shared/types';
import type { AppPaths } from '../core/paths';
import { dirSize, freeSpace, removeTree, ensureDir, writeFileAtomic, nowIso } from '../core/fsx';

export async function storageUsage(paths: AppPaths): Promise<StorageUsage> {
  const [instancesBytes, modStoreBytes, downloadsBytes, backupsBytes, cacheBytes, logsBytes] = await Promise.all([
    dirSize(paths.instances),
    dirSize(paths.modStore),
    dirSize(paths.downloads),
    dirSize(paths.backups),
    dirSize(paths.cache),
    dirSize(paths.logs)
  ]);
  let databaseBytes = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      databaseBytes += (await stat(paths.database + suffix)).size;
    } catch {
      /* optional files */
    }
  }
  const tempBytes = await dirSize(paths.temp);
  return {
    totalBytes: instancesBytes + modStoreBytes + downloadsBytes + backupsBytes + cacheBytes + logsBytes + databaseBytes + tempBytes,
    instancesBytes,
    modStoreBytes,
    downloadsBytes,
    backupsBytes,
    cacheBytes: cacheBytes + tempBytes,
    logsBytes,
    databaseBytes,
    freeBytes: await freeSpace(paths.root)
  };
}

/** Empties a folder but keeps the folder itself. Returns the bytes freed. */
export async function emptyFolder(dir: string): Promise<number> {
  const before = await dirSize(dir);
  try {
    for (const name of await readdir(dir)) await removeTree(join(dir, name));
  } catch {
    /* folder missing */
  }
  await ensureDir(dir);
  return before - (await dirSize(dir));
}

export async function writeDiagnostics(target: string, info: Record<string, unknown>, logs: string[]): Promise<void> {
  const report = {
    format: 'underune-diagnostics',
    createdAt: nowIso(),
    system: {
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      cpus: os.cpus().length,
      totalMemoryGb: Math.round(os.totalmem() / 1024 ** 3),
      versions: process.versions
    },
    ...info,
    recentLogs: logs
  };
  await writeFileAtomic(target, JSON.stringify(report, null, 2));
}
/* Made by Crumbs + 21kid */
