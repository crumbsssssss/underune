/**
 * Reads metadata from a GameMaker data file (data.win).
 *
 * A data.win is an "IFF" container: the 4 bytes "FORM", a 32-bit size, then
 * a sequence of chunks, each "NAME" + 32-bit size + payload. We only read:
 *   GEN8 - general info: internal name, window title ("display name"),
 *          bytecode version, build timestamp, Steam app id.
 *   STRG - the game's string table (used to find the version text such as
 *          "1.52" and Deltarune's chapter titles).
 * The file is read with small positioned reads, so even a 160 MB data.win
 * costs only a few milliseconds unless the string table is requested.
 */
import { open, stat, type FileHandle } from 'node:fs/promises';

export interface Gen8Info {
  name: string;
  displayName: string;
  bytecodeVersion: number;
  builtAt: string | null;
  steamAppId: number;
  windowWidth: number;
  windowHeight: number;
}

export interface GameMakerInfo {
  gen8: Gen8Info;
  chunks: Record<string, { offset: number; size: number }>;
  strings: string[] | null;
}

export class GameMakerFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameMakerFormatError';
  }
}

async function readAt(fh: FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, position);
  if (bytesRead !== length) throw new GameMakerFormatError('Unexpected end of file');
  return buf;
}

/** GameMaker string references point at the text; the 32-bit length sits just before it. */
async function readStringAt(fh: FileHandle, pointer: number, fileSize: number): Promise<string> {
  if (pointer < 4 || pointer >= fileSize) return '';
  const len = (await readAt(fh, pointer - 4, 4)).readUInt32LE(0);
  if (len > 4096 || pointer + len > fileSize) return '';
  return (await readAt(fh, pointer, len)).toString('utf8');
}

export async function readGameMakerInfo(path: string, opts: { strings?: boolean } = {}): Promise<GameMakerInfo> {
  const size = (await stat(path)).size;
  if (size < 16) throw new GameMakerFormatError('File is too small to be a GameMaker data file');
  const fh = await open(path, 'r');
  try {
    const head = await readAt(fh, 0, 8);
    if (head.toString('ascii', 0, 4) !== 'FORM') throw new GameMakerFormatError('Not a GameMaker data file (missing FORM header)');
    const chunks: Record<string, { offset: number; size: number }> = {};
    let pos = 8;
    const end = Math.min(size, 8 + head.readUInt32LE(4));
    while (pos + 8 <= end) {
      const h = await readAt(fh, pos, 8);
      const name = h.toString('ascii', 0, 4);
      const chunkSize = h.readUInt32LE(4);
      if (!/^[A-Z0-9]{4}$/.test(name) || pos + 8 + chunkSize > size) break;
      chunks[name] = { offset: pos + 8, size: chunkSize };
      pos += 8 + chunkSize;
    }
    const gen8Chunk = chunks.GEN8;
    if (!gen8Chunk || gen8Chunk.size < 124) throw new GameMakerFormatError('GEN8 chunk missing or truncated');
    const g = await readAt(fh, gen8Chunk.offset, 124);
    const timestamp = Number(g.readBigUInt64LE(92));
    const gen8: Gen8Info = {
      bytecodeVersion: g.readUInt8(1),
      name: await readStringAt(fh, g.readUInt32LE(40), size),
      windowWidth: g.readUInt32LE(60),
      windowHeight: g.readUInt32LE(64),
      builtAt: timestamp > 0 && timestamp < 4_102_444_800 ? new Date(timestamp * 1000).toISOString() : null,
      displayName: await readStringAt(fh, g.readUInt32LE(100), size),
      steamAppId: g.readInt32LE(120)
    };

    let strings: string[] | null = null;
    if (opts.strings && chunks.STRG) {
      const { offset, size: strgSize } = chunks.STRG;
      const data = await readAt(fh, offset, strgSize);
      const count = data.readUInt32LE(0);
      strings = [];
      for (let i = 0; i < count && 4 + i * 4 + 4 <= data.length; i++) {
        const abs = data.readUInt32LE(4 + i * 4);
        const rel = abs - offset;
        if (rel < 0 || rel + 4 > data.length) continue;
        const len = data.readUInt32LE(rel);
        if (rel + 4 + len > data.length) continue;
        strings.push(data.toString('utf8', rel + 4, rel + 4 + len));
      }
    }
    return { gen8, chunks, strings };
  } finally {
    await fh.close();
  }
}

/**
 * Finds the version text shown by the game (Undertale "1.08", Deltarune "1.52").
 * Only data files that contain Toby Fox's copyright line are considered, and
 * only strings shaped like "1.08". Returns null when nothing qualifies.
 */
export function detectDisplayVersion(strings: string[] | null): string | null {
  if (!strings || !strings.some((s) => s.includes('Toby Fox'))) return null;
  const candidates = strings.filter((s) => /^\d\.\d{2}$/.test(s));
  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => Number(b) - Number(a))[0];
}
/* Made by Crumbs + 21kid */
