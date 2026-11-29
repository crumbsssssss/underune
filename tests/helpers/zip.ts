/**
 * Test-only ZIP writer. Normal ZIP libraries refuse to create malicious
 * archives, so this tiny "stored" (uncompressed) writer lets tests build
 * archives with traversal paths, symlinks, duplicate names, etc.
 * It also builds normal deflate archives via yazl for realistic fixtures.
 */
import { crc32, deflateRawSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

export interface RawZipEntry {
  name: string;
  data?: Buffer | string;
  /** Unix mode (e.g. 0o120777 for a symlink). */
  unixMode?: number;
  encrypted?: boolean;
  /** Store compressed with deflate (lets tests make high-ratio entries). */
  deflate?: boolean;
}

export function buildZip(entries: RawZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? '', 'utf8');
    let body = e.deflate ? deflateRawSync(raw) : raw;
    // Real "traditional PKWARE" encrypted entries start with a 12-byte header.
    if (e.encrypted) body = Buffer.concat([Buffer.alloc(12, 0x5a), body]);
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(raw);
    const flags = 0x0800 | (e.encrypted ? 0x0001 : 0);
    const method = e.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(e.unixMode ? (3 << 8) | 20 : 20, 4); // made by Unix when a mode is given
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc >>> 0, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(e.unixMode ? (e.unixMode << 16) >>> 0 : 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

export function writeZip(path: string, entries: RawZipEntry[]): string {
  writeFileSync(path, buildZip(entries));
  return path;
}

/** Creates a real .7z archive using the bundled 7-Zip WebAssembly build. */
export async function write7z(path: string, files: Record<string, string | Buffer>): Promise<string> {
  const mod = (await import('7z-wasm')) as unknown as { default?: unknown };
  const factory = (mod.default ?? mod) as (o: object) => Promise<{
    FS: { mkdir(p: string): void; writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array; chdir(p: string): void };
    callMain(a: string[]): void;
  }>;
  const sz = await factory({ print: () => {}, printErr: () => {} });
  sz.FS.mkdir('/src');
  for (const [name, data] of Object.entries(files)) {
    const parts = name.split('/');
    let dir = '/src';
    for (const p of parts.slice(0, -1)) {
      dir += `/${p}`;
      try {
        sz.FS.mkdir(dir);
      } catch {
        /* exists */
      }
    }
    sz.FS.writeFile(`/src/${name}`, typeof data === 'string' ? Buffer.from(data) : data);
  }
  sz.FS.chdir('/src');
  sz.callMain(['a', '/out.7z', '.', '-bd']);
  writeFileSync(path, sz.FS.readFile('/out.7z'));
  return path;
}
/* Made by Crumbs + 21kid */
