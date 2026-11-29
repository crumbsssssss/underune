/**
 * Applies mods to an instance's game folder - deterministically.
 *
 * The content of every file a mod touches is computed as:
 *     original file  ->  mod 1 (lowest load order)  ->  mod 2  ->  ...
 * where an "overlay" replaces the content and a "patch" transforms it.
 * Disabled mods are simply skipped. Because the result depends only on the
 * originals and the mod list, enabling, disabling, reordering, uninstalling
 * and crash recovery all use this one function.
 *
 * Safety: all new contents are produced in a staging folder first. Only
 * when everything succeeded are files moved into place, while a journal
 * (txn.json) records which paths are being changed. If Underune stops in
 * the middle, recoverJournal() recomputes those paths from the database.
 */
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { UnderuneError } from '@shared/errors';
import type { ModFileRecord } from '@shared/types';
import { hashBuffer, hashFile, isInside, newId, pathExists, readJsonFile, renameWithRetry, safeJoin, writeFileAtomic } from '../core/fsx';
import type { ModStore, OriginalsStore } from './storage';
import { decodeVcdiff } from './vcdiff';

export interface ModLayer {
  modId: string;
  modName: string;
  enabled: boolean;
  files: ModFileRecord[];
}

export interface ApplyContext {
  gameDir: string;
  instanceDir: string;
  store: ModStore;
  originals: OriginalsStore;
  xdelta3Path?: string | null;
  onProgress?: (done: number, total: number, path: string) => void;
}

export interface LayerHashes {
  /** modId -> targetPath(lowercase) -> hashes before/after this mod */
  [modId: string]: Record<string, { input: string | null; output: string | null }>;
}

const journalPath = (ctx: ApplyContext) => join(ctx.instanceDir, 'txn.json');

async function applyPatchFile(ctx: ApplyContext, sourceFile: string, patchFile: string, outFile: string, label: string): Promise<void> {
  const [source, patch] = await Promise.all([readFile(sourceFile), readFile(patchFile)]);
  try {
    const out = await decodeVcdiff(patch, source);
    await writeFile(outFile, out);
  } catch (err) {
    const secondary = err instanceof UnderuneError && /secondary compression/.test(err.message);
    if (secondary && ctx.xdelta3Path) {
      await new Promise<void>((resolve, reject) =>
        execFile(ctx.xdelta3Path!, ['-d', '-f', '-s', sourceFile, patchFile, outFile], { windowsHide: true, timeout: 300_000 }, (e, _o, stderr) =>
          e ? reject(new UnderuneError('PATCH_MISMATCH', `xdelta3 could not apply the patch for ${label}: ${stderr || e.message}`)) : resolve()
        )
      );
      return;
    }
    if (err instanceof UnderuneError && err.code === 'PATCH_MISMATCH') {
      throw new UnderuneError('PATCH_MISMATCH', `${label}: ${err.message}`, { hint: err.hint });
    }
    throw err;
  }
}

/**
 * Computes the final content of `paths` for the given layers (in order) and
 * moves the results into the game folder. Returns per-layer hashes.
 */
export async function rebuildPaths(ctx: ApplyContext, layers: ModLayer[], paths: string[]): Promise<LayerHashes> {
  const unique = [...new Map(paths.map((p) => [p.toLowerCase(), p])).values()];
  const staging = join(ctx.instanceDir, '.staging', newId());
  await mkdir(staging, { recursive: true });
  const hashes: LayerHashes = {};
  const finals: { path: string; file: string | null }[] = [];
  try {
    // ---- phase 1: compute everything in staging (game folder untouched) ----
    let done = 0;
    for (const path of unique) {
      const key = path.toLowerCase();
      const orig = await ctx.originals.get(path);
      if (!orig) throw new UnderuneError('INTERNAL', `No backup of the original ${path} exists.`);
      let file = orig.file;
      let sha = orig.sha256;
      for (const layer of layers) {
        if (!layer.enabled) continue;
        for (const rec of layer.files) {
          if (rec.targetPath.toLowerCase() !== key) continue;
          const input = sha;
          if (rec.kind === 'overlay') {
            file = ctx.store.objectPath(rec.payloadSha256);
            sha = rec.payloadSha256;
          } else {
            if (!file) throw new UnderuneError('PATCH_MISMATCH', `${layer.modName} patches ${path}, but that file does not exist at this point.`);
            const out = join(staging, `${newId()}.bin`);
            await applyPatchFile(ctx, file, ctx.store.objectPath(rec.payloadSha256), out, layer.modName);
            file = out;
            sha = hashBuffer(await readFile(out));
          }
          (hashes[layer.modId] ??= {})[key] = { input, output: sha };
        }
      }
      finals.push({ path, file });
      ctx.onProgress?.(++done, unique.length * 2, path);
    }

    // ---- phase 2: commit (journaled) ----------------------------------------
    await writeFileAtomic(journalPath(ctx), JSON.stringify({ paths: unique, startedAt: new Date().toISOString() }));
    let committed = 0;
    for (const f of finals) {
      const target = safeJoin(ctx.gameDir, f.path);
      if (f.file === null) {
        await rm(target, { force: true });
      } else {
        await mkdir(dirname(target), { recursive: true });
        if (isInside(staging, f.file)) {
          await renameWithRetry(f.file, target);
        } else {
          const tmp = `${target}.underune-tmp`;
          await copyFile(f.file, tmp, constants.COPYFILE_FICLONE);
          await renameWithRetry(tmp, target);
        }
      }
      ctx.onProgress?.(unique.length + ++committed, unique.length * 2, f.path);
    }
    return hashes;
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function clearJournal(ctx: ApplyContext): Promise<void> {
  await rm(journalPath(ctx), { force: true });
}

/** Finishes or undoes an interrupted change by recomputing the journaled paths. */
export async function recoverJournal(ctx: ApplyContext, layers: ModLayer[]): Promise<string[] | null> {
  const j = await readJsonFile<{ paths: string[] }>(journalPath(ctx));
  if (!j?.paths?.length) {
    if (await pathExists(journalPath(ctx))) await clearJournal(ctx);
    return null;
  }
  await rebuildPaths(ctx, layers, j.paths);
  await clearJournal(ctx);
  return j.paths;
}

/** Hashes the current game files for the given paths (used for verification). */
export async function currentHashes(ctx: ApplyContext, paths: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const p of paths) {
    const abs = safeJoin(ctx.gameDir, p);
    out[p.toLowerCase()] = (await pathExists(abs)) ? await hashFile(abs) : null;
  }
  return out;
}
/* Made by Crumbs + 21kid */
