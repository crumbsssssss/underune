/**
 * Safe archive reading (ZIP, 7z, RAR) for untrusted mod downloads.
 *
 * Every archive is fully inspected BEFORE anything is extracted, and is
 * rejected as a whole when it contains:
 *   - paths that are absolute, contain "..", device names or control chars;
 *   - symbolic links; the same path twice (case-insensitive);
 *   - password-protected entries; too many entries;
 *   - more data than allowed, or "zip bomb" compression ratios.
 * Extraction writes only the entries the installer asked for, into a target
 * folder, through safeJoin() - so nothing can land outside that folder.
 *
 * ZIP files are streamed from disk with yauzl. 7z/RAR are handled by 7-Zip
 * compiled to WebAssembly, running on an in-memory file system: the 7-Zip
 * code never sees the real disk.
 */
import { createWriteStream } from 'node:fs';
import { open as openFile, stat, mkdir } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import yauzl from 'yauzl';
import { UnderuneError } from '@shared/errors';
import { LIMITS, normalizeArchivePath, sniffArchiveType } from '@shared/fileRules';
import { hashFile, renameWithRetry, safeJoin, writeFileAtomic } from '../core/fsx';

export interface ArchiveEntryInfo {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  compressedSize: number;
}

export interface OpenedArchive {
  format: 'zip' | '7z' | 'rar';
  fileName: string;
  sizeBytes: number;
  sha256: string;
  /** Files only (directories are omitted). */
  entries: ArchiveEntryInfo[];
  /** Extracts the given entry paths into destDir. Returns path -> absolute file. */
  extract(paths: string[], destDir: string): Promise<Map<string, string>>;
  close(): Promise<void>;
}

export interface ArchiveLimits {
  maxEntries: number;
  maxExtractedBytes: number;
  maxCompressionRatio: number;
  ratioCheckMinBytes: number;
}

const DEFAULT_LIMITS: ArchiveLimits = {
  maxEntries: LIMITS.maxEntries,
  maxExtractedBytes: LIMITS.maxExtractedBytes,
  maxCompressionRatio: LIMITS.maxCompressionRatio,
  ratioCheckMinBytes: LIMITS.ratioCheckMinBytes
};

interface RawEntry {
  name: string;
  isDirectory: boolean;
  isSymlink: boolean;
  encrypted: boolean;
  size: number;
  compressedSize: number;
}

/** Validates the raw listing and returns safe file entries, or throws. */
export function validateListing(raw: RawEntry[], limits: ArchiveLimits = DEFAULT_LIMITS): ArchiveEntryInfo[] {
  if (raw.length > limits.maxEntries) throw new UnderuneError('UNSAFE_ARCHIVE', `The archive contains too many files (${raw.length}).`);
  const problems: string[] = [];
  const seen = new Map<string, string>();
  const files: ArchiveEntryInfo[] = [];
  let total = 0;
  for (const e of raw) {
    const norm = normalizeArchivePath(e.name);
    if (!norm.ok) {
      problems.push(`"${e.name}": ${norm.reason}`);
      continue;
    }
    if (e.isSymlink) {
      problems.push(`"${e.name}": symbolic links are not allowed`);
      continue;
    }
    if (e.encrypted) throw new UnderuneError('UNSUPPORTED_FORMAT', 'This archive is password-protected, so it cannot be installed automatically.');
    if (e.isDirectory) continue;
    const key = norm.path.toLowerCase();
    if (seen.has(key)) {
      problems.push(`"${e.name}" appears twice in the archive`);
      continue;
    }
    seen.set(key, norm.path);
    if (e.size >= limits.ratioCheckMinBytes && e.compressedSize > 0 && e.size / e.compressedSize > limits.maxCompressionRatio) {
      problems.push(`"${e.name}" has a suspicious compression ratio (possible zip bomb)`);
      continue;
    }
    total += e.size;
    files.push({ name: e.name, path: norm.path, isDirectory: false, size: e.size, compressedSize: e.compressedSize });
  }
  if (problems.length) {
    throw new UnderuneError('UNSAFE_ARCHIVE', 'This archive was rejected because it contains unsafe entries.', {
      hint: problems.slice(0, 5).join('; ') + (problems.length > 5 ? ` (+${problems.length - 5} more)` : ''),
      details: { problems }
    });
  }
  if (total > limits.maxExtractedBytes) throw new UnderuneError('UNSAFE_ARCHIVE', 'The archive would extract to more data than Underune allows.');
  return files;
}

export async function openArchive(filePath: string, limits: ArchiveLimits = DEFAULT_LIMITS): Promise<OpenedArchive> {
  const st = await stat(filePath);
  if (st.size > LIMITS.maxArchiveBytes) throw new UnderuneError('UNSAFE_ARCHIVE', 'The file is larger than Underune allows for a mod.');
  const fh = await openFile(filePath, 'r');
  const head = Buffer.alloc(8);
  await fh.read(head, 0, 8, 0);
  await fh.close();
  const kind = sniffArchiveType(head);
  const sha256 = await hashFile(filePath);
  if (kind === 'zip') return openZip(filePath, st.size, sha256, limits);
  if (kind === '7z' || kind === 'rar') return openSevenZip(filePath, kind, st.size, sha256, limits);
  throw new UnderuneError('UNSUPPORTED_FORMAT', 'This file is not a ZIP, 7z or RAR archive.');
}

// ------------------------------------------------------------------ ZIP

const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

function decodeZipName(raw: Buffer, utf8: boolean): string {
  if (utf8) return raw.toString('utf8');
  let out = '';
  for (const b of raw) out += b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80];
  return out;
}

function openZipFile(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: true }, (err, zip) => (err ? reject(err) : resolve(zip!)));
  });
}

async function openZip(filePath: string, sizeBytes: number, sha256: string, limits: ArchiveLimits): Promise<OpenedArchive> {
  let zip: yauzl.ZipFile;
  try {
    zip = await openZipFile(filePath);
  } catch (err) {
    throw new UnderuneError('UNSUPPORTED_FORMAT', `The ZIP file is damaged or incomplete: ${(err as Error).message}`);
  }
  const rawEntries: RawEntry[] = [];
  const byName = new Map<string, yauzl.Entry>();
  await new Promise<void>((resolve, reject) => {
    zip.on('entry', (entry: yauzl.Entry) => {
      const name = decodeZipName(entry.fileName as unknown as Buffer, (entry.generalPurposeBitFlag & 0x800) !== 0);
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
      rawEntries.push({
        name,
        isDirectory: name.endsWith('/') || name.endsWith('\\'),
        isSymlink: mode === 0o120000,
        encrypted: entry.isEncrypted(),
        size: entry.uncompressedSize,
        compressedSize: entry.compressedSize
      });
      byName.set(name, entry);
      if (rawEntries.length > limits.maxEntries) return reject(new UnderuneError('UNSAFE_ARCHIVE', 'The archive contains too many files.'));
      zip.readEntry();
    });
    zip.on('end', () => resolve());
    zip.on('error', (err) => reject(new UnderuneError('UNSUPPORTED_FORMAT', `The ZIP file could not be read: ${err.message}`)));
    zip.readEntry();
  }).catch((err) => {
    zip.close();
    throw err;
  });

  let entries: ArchiveEntryInfo[];
  try {
    entries = validateListing(rawEntries, limits);
  } catch (err) {
    zip.close();
    throw err;
  }
  const byPath = new Map(entries.map((e) => [e.path, byName.get(e.name)!]));

  return {
    format: 'zip',
    fileName: basename(filePath),
    sizeBytes,
    sha256,
    entries,
    async extract(paths, destDir) {
      const out = new Map<string, string>();
      for (const p of paths) {
        const entry = byPath.get(p);
        if (!entry) throw new UnderuneError('NOT_FOUND', `"${p}" is not in the archive.`);
        const target = safeJoin(destDir, p);
        await mkdir(dirname(target), { recursive: true });
        const tmp = `${target}.partial`;
        const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) =>
          zip.openReadStream(entry, (err, s) => (err ? reject(err) : resolve(s!)))
        );
        let written = 0;
        const limiter = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            written += chunk.length;
            if (written > entry.uncompressedSize) cb(new UnderuneError('UNSAFE_ARCHIVE', `"${p}" is larger than the archive claims.`));
            else cb(null, chunk);
          }
        });
        await pipeline(stream, limiter, createWriteStream(tmp));
        await renameWithRetry(tmp, target);
        out.set(p, target);
      }
      return out;
    },
    async close() {
      zip.close();
    }
  };
}

// ------------------------------------------------------------------ 7z / RAR

interface SevenZipModule {
  FS: {
    open(path: string, flags: string): unknown;
    write(stream: unknown, data: Uint8Array, offset: number, length: number): void;
    close(stream: unknown): void;
    readFile(path: string): Uint8Array;
    mkdir(path: string): void;
    analyzePath(path: string): { exists: boolean };
  };
  callMain(args: string[]): void;
}

async function createSevenZip(output: string[]): Promise<SevenZipModule> {
  const mod = (await import('7z-wasm')) as unknown as { default?: unknown };
  const factory = (mod.default ?? mod) as (opts: object) => Promise<SevenZipModule>;
  return factory({ print: (s: string) => output.push(s), printErr: (s: string) => output.push(s), noExitRuntime: true });
}

/** Parses `7zz l -slt` output into raw entries. */
export function parseSevenZipListing(lines: string[]): RawEntry[] {
  const entries: RawEntry[] = [];
  let cur: Record<string, string> | null = null;
  let started = false;
  const flush = () => {
    if (cur && cur.Path !== undefined) {
      const attrs = cur.Attributes ?? '';
      entries.push({
        name: cur.Path,
        isDirectory: cur.Folder === '+' || /^D/.test(attrs),
        isSymlink: !!cur['Symbolic Link'] || /\bl[rwx-]{9}\b/.test(attrs),
        encrypted: cur.Encrypted === '+',
        size: Number(cur.Size ?? 0) || 0,
        compressedSize: Number(cur['Packed Size'] ?? 0) || 0
      });
    }
    cur = null;
  };
  for (const line of lines) {
    if (line.startsWith('----------')) {
      started = true;
      continue;
    }
    if (!started) continue;
    if (line.trim() === '') {
      flush();
      continue;
    }
    const m = line.match(/^([^=]+?) = (.*)$/);
    if (!m) continue;
    if (m[1] === 'Path') {
      flush();
      cur = {};
    }
    if (cur) cur[m[1]] = m[2];
  }
  flush();
  return entries;
}

async function openSevenZip(filePath: string, format: '7z' | 'rar', sizeBytes: number, sha256: string, limits: ArchiveLimits): Promise<OpenedArchive> {
  if (sizeBytes > 1024 * 1024 * 1024) throw new UnderuneError('UNSAFE_ARCHIVE', '7z/RAR archives larger than 1 GB are not supported.');
  const { readFile } = await import('node:fs/promises');
  const data = new Uint8Array(await readFile(filePath));
  const archiveName = `/in/archive.${format}`;
  const load = async (output: string[]) => {
    const sz = await createSevenZip(output);
    sz.FS.mkdir('/in');
    const s = sz.FS.open(archiveName, 'w+');
    sz.FS.write(s, data, 0, data.length);
    sz.FS.close(s);
    return sz;
  };
  const listing: string[] = [];
  const lister = await load(listing);
  try {
    lister.callMain(['l', '-slt', '-sccUTF-8', archiveName]);
  } catch {
    /* exit status is reported through output */
  }
  if (listing.some((l) => /Can not open the file as archive|Unexpected end of archive|ERROR:/i.test(l))) {
    throw new UnderuneError('UNSUPPORTED_FORMAT', `The ${format.toUpperCase()} archive is damaged or incomplete.`);
  }
  if (listing.some((l) => /Wrong password|encrypted/i.test(l) && !/Encrypted = -/.test(l))) {
    throw new UnderuneError('UNSUPPORTED_FORMAT', 'This archive is password-protected, so it cannot be installed automatically.');
  }
  const entries = validateListing(parseSevenZipListing(listing), limits);
  const byPath = new Map(entries.map((e) => [e.path, e]));

  return {
    format,
    fileName: basename(filePath),
    sizeBytes,
    sha256,
    entries,
    async extract(paths, destDir) {
      const out = new Map<string, string>();
      if (paths.length === 0) return out;
      const log: string[] = [];
      const sz = await load(log);
      sz.FS.mkdir('/out');
      try {
        sz.callMain(['x', archiveName, '-o/out', '-y', '-bd', '-sccUTF-8']);
      } catch {
        /* checked below */
      }
      for (const p of paths) {
        const e = byPath.get(p);
        if (!e) throw new UnderuneError('NOT_FOUND', `"${p}" is not in the archive.`);
        const inner = `/out/${e.name.replace(/\\/g, '/')}`;
        if (!sz.FS.analyzePath(inner).exists) throw new UnderuneError('UNSUPPORTED_FORMAT', `"${p}" could not be extracted from the archive.`, { hint: log.slice(-3).join(' ') });
        const bytes = sz.FS.readFile(inner);
        if (bytes.length !== e.size) throw new UnderuneError('UNSAFE_ARCHIVE', `"${p}" did not extract to its declared size.`);
        const target = safeJoin(destDir, p);
        await writeFileAtomic(target, bytes);
        out.set(p, target);
      }
      return out;
    },
    async close() {
      /* in-memory module is garbage collected */
    }
  };
}
/* Made by Crumbs + 21kid */
