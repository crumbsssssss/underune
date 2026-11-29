/**
 * Two small stores used by the mod installer.
 *
 * ModStore - every file a mod installs (or every patch it applies) is kept
 *   once, named by its SHA-256 ("content addressed"):
 *       <data>/mods/objects/ab/abcdef0123...
 *   So re-enabling, reordering or reinstalling a mod never needs the
 *   original download again, and identical files are stored only once.
 *
 * OriginalsStore - before a mod touches a game file inside an instance for
 *   the first time, the original is copied to
 *       <data>/backups/<instance>/objects/<sha256>
 *   and recorded in originals.json (sha256 = null means "the file did not
 *   exist originally"). These backups make uninstalling, disabling and
 *   "restore original files" exact.
 */
import { constants } from 'node:fs';
import { copyFile, readdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { UnderuneError } from '@shared/errors';
import { ensureDir, hashFile, pathExists, readJsonFile, renameWithRetry, safeJoin, writeFileAtomic } from '../core/fsx';

export class ModStore {
  constructor(private readonly root: string) {}

  objectPath(sha256: string): string {
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new UnderuneError('INVALID_INPUT', 'Invalid object id.');
    return join(this.root, 'objects', sha256.slice(0, 2), sha256);
  }

  async has(sha256: string): Promise<boolean> {
    return pathExists(this.objectPath(sha256));
  }

  /** Copies a file into the store and returns its SHA-256. */
  async put(file: string): Promise<string> {
    const sha = await hashFile(file);
    const target = this.objectPath(sha);
    if (!(await pathExists(target))) {
      await ensureDir(dirname(target));
      const tmp = `${target}.${process.pid}.tmp`;
      await copyFile(file, tmp, constants.COPYFILE_FICLONE);
      await renameWithRetry(tmp, target);
    }
    return sha;
  }

  /** Verifies an object still has the content its name promises. */
  async verify(sha256: string): Promise<boolean> {
    const p = this.objectPath(sha256);
    return (await pathExists(p)) && (await hashFile(p)) === sha256;
  }

  /** Deletes objects that nothing references any more. Returns bytes freed. */
  async collectGarbage(referenced: Set<string>): Promise<number> {
    let freed = 0;
    const objects = join(this.root, 'objects');
    if (!(await pathExists(objects))) return 0;
    for (const prefix of await readdir(objects)) {
      for (const name of await readdir(join(objects, prefix))) {
        if (!referenced.has(name)) {
          const p = join(objects, prefix, name);
          freed += (await stat(p)).size;
          await rm(p, { force: true });
        }
      }
    }
    return freed;
  }
}

interface OriginalsIndex {
  format: 1;
  files: Record<string, { sha256: string | null; size: number }>;
}

export class OriginalsStore {
  private index: OriginalsIndex | null = null;

  constructor(private readonly dir: string, private readonly gameDir: string) {}

  private get indexPath(): string {
    return join(this.dir, 'originals.json');
  }

  private async load(): Promise<OriginalsIndex> {
    if (!this.index) this.index = (await readJsonFile<OriginalsIndex>(this.indexPath)) ?? { format: 1, files: {} };
    return this.index;
  }

  private objectPath(sha: string): string {
    return join(this.dir, 'objects', sha);
  }

  /** Backs up the current (original) content of a game file, once. */
  async ensure(relPath: string): Promise<void> {
    const idx = await this.load();
    const key = relPath.toLowerCase();
    if (Object.keys(idx.files).some((k) => k.toLowerCase() === key)) return;
    const abs = safeJoin(this.gameDir, relPath);
    if (await pathExists(abs)) {
      const sha = await hashFile(abs);
      const obj = this.objectPath(sha);
      if (!(await pathExists(obj))) {
        await ensureDir(dirname(obj));
        await copyFile(abs, `${obj}.tmp`, constants.COPYFILE_FICLONE);
        if ((await hashFile(`${obj}.tmp`)) !== sha) throw new UnderuneError('IO', `Backup of ${relPath} could not be verified.`);
        await renameWithRetry(`${obj}.tmp`, obj);
      }
      idx.files[relPath] = { sha256: sha, size: (await stat(abs)).size };
    } else {
      idx.files[relPath] = { sha256: null, size: 0 };
    }
    await writeFileAtomic(this.indexPath, JSON.stringify(idx, null, 2));
  }

  async get(relPath: string): Promise<{ sha256: string | null; file: string | null } | null> {
    const idx = await this.load();
    const key = Object.keys(idx.files).find((k) => k.toLowerCase() === relPath.toLowerCase());
    if (!key) return null;
    const rec = idx.files[key];
    return { sha256: rec.sha256, file: rec.sha256 ? this.objectPath(rec.sha256) : null };
  }

  async list(): Promise<{ path: string; sha256: string | null; size: number }[]> {
    const idx = await this.load();
    return Object.entries(idx.files).map(([path, r]) => ({ path, sha256: r.sha256, size: r.size }));
  }

  /** Re-hashes every backed-up original. Returns the paths whose backup is damaged. */
  async verifyAll(): Promise<string[]> {
    const bad: string[] = [];
    for (const r of await this.list()) {
      if (!r.sha256) continue;
      const p = this.objectPath(r.sha256);
      if (!(await pathExists(p)) || (await hashFile(p)) !== r.sha256) bad.push(r.path);
    }
    return bad;
  }
}
/* Made by Crumbs + 21kid */
