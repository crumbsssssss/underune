/**
 * Rules for files published to an Underune community server.
 *
 * Used twice with the same code: by the launcher (to warn the creator
 * before uploading) and by the server (to enforce the rules on upload).
 *
 * A publishable mod:
 *   - is a .zip/.7z/.rar archive that passes every archive safety check, or
 *     a single .xdelta/.vcdiff patch;
 *   - contains no programs or scripts;
 *   - does NOT contain a full data.win: Underune never redistributes game
 *     data - creators publish an xdelta patch instead (Publish -> Create patch);
 *   - contains at least one file that can be installed;
 *   - if it has an underune-mod.json, that manifest must be valid.
 */
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import { DOC_EXTENSIONS, extensionOf, isExecutableName, LIMITS, PATCH_EXTENSIONS } from '@shared/fileRules';
import type { ValidationReport } from '@shared/types';
import { hashFile } from '../core/fsx';
import { openArchive } from './archive';
import { inspectVcdiff } from './vcdiff';
import { parseManifest } from './analyzer';

export async function validatePublishFile(filePath: string, gameId: GameId, fileName = basename(filePath)): Promise<ValidationReport> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const size = (await stat(filePath)).size;
  const report: ValidationReport = { ok: false, fileName, sizeBytes: size, sha256: '', format: 'unknown', entries: 0, errors, warnings, installableFiles: [] };
  if (size > LIMITS.maxUploadBytes) {
    errors.push(`The file is larger than ${Math.round(LIMITS.maxUploadBytes / 1024 / 1024)} MB.`);
    return report;
  }
  const ext = extensionOf(fileName);
  if (PATCH_EXTENSIONS.has(ext)) {
    report.format = 'xdelta patch';
    report.sha256 = await hashFile(filePath);
    try {
      const info = inspectVcdiff(new Uint8Array(await readFile(filePath)));
      if (info.secondaryCompressor !== null) warnings.push('This patch uses xdelta3 secondary compression; players need xdelta3 configured to install it. Create it with Underune (Publish → Create patch) for best compatibility.');
      report.entries = 1;
      report.installableFiles = [fileName];
    } catch (err) {
      errors.push((err as Error).message);
    }
    report.ok = errors.length === 0;
    return report;
  }
  let archive;
  try {
    archive = await openArchive(filePath);
  } catch (err) {
    const e = err as UnderuneError;
    errors.push(e.hint ? `${e.message} ${e.hint}` : e.message);
    return report;
  }
  try {
    report.format = archive.format.toUpperCase();
    report.sha256 = archive.sha256;
    report.entries = archive.entries.length;
    const programs = archive.entries.filter((e) => isExecutableName(e.path)).map((e) => e.path);
    if (programs.length) errors.push(`Remove programs and scripts before publishing: ${programs.slice(0, 5).join(', ')}${programs.length > 5 ? '…' : ''}`);
    const dataWin = archive.entries.filter((e) => /(^|\/)data\.win$/i.test(e.path)).map((e) => e.path);
    if (dataWin.length) {
      errors.push(`Do not upload data.win (${dataWin.join(', ')}). It contains the whole game. Publish an xdelta patch instead - use "Create patch" on the Publish page.`);
    }
    const manifest = archive.entries.find((e) => /(^|\/)underune-mod\.json$/i.test(e.path));
    if (manifest) {
      const out = await archive.extract([manifest.path], `${filePath}.manifest-check`);
      const text = await readFile(out.get(manifest.path)!, 'utf8');
      const { error } = parseManifest(text, gameId);
      if (error) errors.push(error);
      const { rm } = await import('node:fs/promises');
      await rm(`${filePath}.manifest-check`, { recursive: true, force: true });
    }
    report.installableFiles = archive.entries
      .filter((e) => !isExecutableName(e.path) && !DOC_EXTENSIONS.has(extensionOf(e.path)) && !/underune-mod\.json$/i.test(e.path))
      .map((e) => e.path);
    if (report.installableFiles.length === 0) errors.push('The archive contains no files that can be installed into the game.');
    if (!manifest && report.installableFiles.length > 0) warnings.push('Tip: add an underune-mod.json to say exactly where each file goes. Without it, Underune matches files to the game automatically.');
  } finally {
    await archive.close();
  }
  report.ok = errors.length === 0;
  return report;
}
/* Made by Crumbs + 21kid */
