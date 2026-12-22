/**
 * File-system helpers used everywhere in the main process.
 *
 * Two rules are enforced here so the rest of the code cannot forget them:
 *  1. Writes are atomic: data goes to a temporary file which is renamed over
 *     the target, so a crash never leaves a half-written file behind.
 *  2. `safeJoin` refuses any path that would escape its root folder.
 */
import { createHash, randomBytes } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { UnderuneError } from '@shared/errors';

export const pathExists = async (p: string): Promise<boolean> => {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
};

export const isFile = async (p: string): Promise<boolean> => {
  try {
    return (await fs.stat(p)).isFile();
  } catch {
    return false;
  }
};

export const isDirectory = async (p: string): Promise<boolean> => {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
};

export const ensureDir = async (p: string): Promise<void> => {
  await fs.mkdir(p, { recursive: true });
};

/** True when `child` is `parent` itself or somewhere inside it. */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Joins a "/"-separated relative path onto root and guarantees the result stays inside root. */
export function safeJoin(root: string, relPath: string): string {
  const target = resolve(root, ...relPath.split('/'));
  if (!isInside(root, target) || target === resolve(root)) {
    throw new UnderuneError('UNSAFE_ARCHIVE', `Refused to use a path outside the target folder: ${relPath}`);
  }
  return target;
}

export const toPosix = (p: string): string => p.split(sep).join('/');

export async function writeFileAtomic(target: string, data: string | Uint8Array): Promise<void> {
  await ensureDir(dirname(target));
  const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
  const handle = await fs.open(tmp, 'w');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await renameWithRetry(tmp, target);
}

/** Windows antivirus/indexers can briefly lock files; retry a few times. */
export async function renameWithRetry(from: string, to: string, attempts = 6): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await fs.rename(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (i >= attempts || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) throw err;
      await new Promise((r) => setTimeout(r, 60 * (i + 1)));
    }
  }
}

export async function removeTree(p: string): Promise<void> {
  await fs.rm(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
}

export async function hashFile(p: string, algorithm: 'sha256' | 'md5' = 'sha256'): Promise<string> {
  const hash = createHash(algorithm);
  await new Promise<void>((resolveP, reject) => {
    const s = createReadStream(p, { highWaterMark: 1024 * 1024 });
    s.on('data', (chunk) => hash.update(chunk));
    s.on('error', reject);
    s.on('end', () => resolveP());
  });
  return hash.digest('hex');
}

export const hashBuffer = (data: Uint8Array, algorithm: 'sha256' | 'md5' = 'sha256'): string =>
  createHash(algorithm).update(data).digest('hex');

export interface WalkEntry {
  absolute: string;
  /** "/" separated path relative to the walk root. */
  relative: string;
  size: number;
}

/** Lists every regular file below `root` (symbolic links are skipped, never followed). */
export async function walkFiles(root: string): Promise<WalkEntry[]> {
  const out: WalkEntry[] = [];
  const visit = async (dir: string): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const abs = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) await visit(abs);
      else if (e.isFile()) {
        const st = await fs.stat(abs);
        out.push({ absolute: abs, relative: toPosix(relative(root, abs)), size: st.size });
      }
    }
  };
  await visit(root);
  return out;
}

export async function dirSize(root: string): Promise<number> {
  if (!(await pathExists(root))) return 0;
  let total = 0;
  for (const f of await walkFiles(root)) total += f.size;
  return total;
}

export interface CopyProgress {
  copiedBytes: number;
  totalBytes: number;
  copiedFiles: number;
  totalFiles: number;
}

/**
 * Copies a folder tree. Reports progress, honours an AbortSignal and uses
 * copy-on-write clones when the file system supports them.
 */
export async function copyTree(
  src: string,
  dest: string,
  opts: { signal?: AbortSignal; onProgress?: (p: CopyProgress) => void; filter?: (rel: string) => boolean } = {}
): Promise<CopyProgress> {
  const files = (await walkFiles(src)).filter((f) => !opts.filter || opts.filter(f.relative));
  const progress: CopyProgress = {
    copiedBytes: 0,
    totalBytes: files.reduce((n, f) => n + f.size, 0),
    copiedFiles: 0,
    totalFiles: files.length
  };
  await ensureDir(dest);
  let lastReport = 0;
  for (const f of files) {
    if (opts.signal?.aborted) throw new UnderuneError('CANCELLED', 'The copy was cancelled.');
    const target = safeJoin(dest, f.relative);
    await ensureDir(dirname(target));
    await fs.copyFile(f.absolute, target, constants.COPYFILE_FICLONE);
    progress.copiedBytes += f.size;
    progress.copiedFiles += 1;
    const now = Date.now();
    if (opts.onProgress && (now - lastReport > 120 || progress.copiedFiles === progress.totalFiles)) {
      lastReport = now;
      opts.onProgress({ ...progress });
    }
  }
  if (process.platform !== 'win32') await copyInternalLinks(src, dest, opts.filter);
  return progress;
}

/**
 * Recreates symbolic links that point to somewhere *inside* the copied tree
 * (macOS .app bundles use them for their frameworks: Versions/Current -> A).
 * Links that point outside the tree are never copied or followed.
 */
async function copyInternalLinks(src: string, dest: string, filter?: (rel: string) => boolean): Promise<void> {
  const srcRoot = resolve(src);
  const visit = async (dir: string): Promise<void> => {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        await visit(abs);
        continue;
      }
      if (!e.isSymbolicLink()) continue;
      const rel = toPosix(relative(srcRoot, abs));
      if (filter && !filter(rel)) continue;
      const target = await fs.readlink(abs);
      if (isAbsolute(target) || !isInside(srcRoot, resolve(dirname(abs), target))) continue;
      const out = safeJoin(dest, rel);
      await ensureDir(dirname(out));
      await fs.rm(out, { force: true, recursive: true });
      await fs.symlink(target, out);
    }
  };
  await visit(srcRoot);
}

export async function readJsonFile<T>(p: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(p, 'utf8')) as T;
  } catch {
    return null;
  }
}

export async function freeSpace(p: string): Promise<number | null> {
  try {
    const s = await fs.statfs(p);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

export const newId = (): string => crypto.randomUUID();
export const nowIso = (): string => new Date().toISOString();
/* Made by Crumbs + 21kid */
