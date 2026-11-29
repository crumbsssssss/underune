/**
 * VCDIFF (RFC 3284) binary patches - the format used by xdelta3 and by most
 * Undertale/Deltarune mods (".xdelta" files).
 *
 * Why patches matter: a patch only contains the *differences* between the
 * original data.win and the modded one, so creators can share mods without
 * redistributing the game's own data.
 *
 * A patch is a list of "windows". Each window rebuilds a slice of the output
 * with three instruction types:
 *   ADD  - insert literal bytes stored in the patch,
 *   RUN  - repeat one byte N times,
 *   COPY - copy bytes from the original file ("source segment") or from
 *          output produced earlier in the same window.
 * Instructions are packed with the RFC's default 256-entry code table, and
 * COPY addresses are compressed with "near"/"same" address caches.
 *
 * xdelta3 adds an Adler-32 checksum per window (VCD_ADLER32). We verify it,
 * which also tells us whether a patch was made for a given source file.
 * xdelta3's optional *secondary compression* (DJW/LZMA/FGK) is not decoded
 * here; such patches are reported clearly (Settings can point to xdelta3).
 */
import { UnderuneError } from '@shared/errors';

const VCD_SOURCE = 0x01;
const VCD_TARGET = 0x02;
const VCD_ADLER32 = 0x04;
const VCD_DECOMPRESS = 0x01;
const VCD_CODETABLE = 0x02;
const VCD_APPHEADER = 0x04;

const NOOP = 0;
const ADD = 1;
const RUN = 2;
const COPY = 3;
const S_NEAR = 4;
const S_SAME = 3;

interface CodeEntry {
  t1: number;
  s1: number;
  m1: number;
  t2: number;
  s2: number;
  m2: number;
}

function buildDefaultCodeTable(): CodeEntry[] {
  const t: CodeEntry[] = [];
  const push = (t1: number, s1: number, m1: number, t2 = NOOP, s2 = 0, m2 = 0) => t.push({ t1, s1, m1, t2, s2, m2 });
  push(RUN, 0, 0);
  for (let s = 0; s <= 17; s++) push(ADD, s, 0);
  for (let m = 0; m <= 8; m++) {
    push(COPY, 0, m);
    for (let s = 4; s <= 18; s++) push(COPY, s, m);
  }
  for (let m = 0; m <= 5; m++) for (let a = 1; a <= 4; a++) for (let c = 4; c <= 6; c++) push(ADD, a, 0, COPY, c, m);
  for (let m = 6; m <= 8; m++) for (let a = 1; a <= 4; a++) push(ADD, a, 0, COPY, 4, m);
  for (let m = 0; m <= 8; m++) push(COPY, 4, m, ADD, 1, 0);
  if (t.length !== 256) throw new Error('VCDIFF code table size mismatch');
  return t;
}
const CODE_TABLE = buildDefaultCodeTable();

export function adler32(buf: Uint8Array, start = 0, end = buf.length): number {
  let a = 1;
  let b = 0;
  let i = start;
  while (i < end) {
    const n = Math.min(3800, end - i);
    for (let k = 0; k < n; k++) {
      a += buf[i++];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const corrupt = (why: string) =>
  new UnderuneError('UNSUPPORTED_FORMAT', `The patch file is damaged or not a valid xdelta/VCDIFF patch (${why}).`);

class Reader {
  constructor(public buf: Uint8Array, public pos = 0, public end = buf.length) {}
  byte(): number {
    if (this.pos >= this.end) throw corrupt('unexpected end of data');
    return this.buf[this.pos++];
  }
  varint(): number {
    let v = 0;
    for (let i = 0; i < 10; i++) {
      const b = this.byte();
      v = v * 128 + (b & 0x7f);
      if (v > Number.MAX_SAFE_INTEGER) throw corrupt('number too large');
      if ((b & 0x80) === 0) return v;
    }
    throw corrupt('number too long');
  }
  u32be(): number {
    const v = (this.byte() * 0x1000000) + (this.byte() << 16) + (this.byte() << 8) + this.byte();
    return v >>> 0;
  }
  bytes(n: number): Uint8Array {
    if (n < 0 || this.pos + n > this.end) throw corrupt('section longer than the file');
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
}

const sizeofVarint = (v: number): number => {
  let n = 1;
  while (v >= 128) {
    v = Math.floor(v / 128);
    n++;
  }
  return n;
};

export interface VcdiffInfo {
  secondaryCompressor: number | null;
  appHeader: string | null;
  firstWindow: { usesSource: boolean; sourceEnd: number; hasChecksum: boolean } | null;
}

/** Reads only the header and the first window header. */
export function inspectVcdiff(patch: Uint8Array): VcdiffInfo {
  const r = new Reader(patch);
  if (r.byte() !== 0xd6 || r.byte() !== 0xc3 || r.byte() !== 0xc4) throw corrupt('missing VCDIFF signature');
  if (r.byte() !== 0x00) throw new UnderuneError('UNSUPPORTED_FORMAT', 'This VCDIFF patch uses an unsupported version.');
  const hdr = r.byte();
  if (hdr & ~0x07) throw corrupt('unknown header flags');
  const secondaryCompressor = hdr & VCD_DECOMPRESS ? r.byte() : null;
  if (hdr & VCD_CODETABLE) throw new UnderuneError('UNSUPPORTED_FORMAT', 'This patch uses a custom VCDIFF code table, which Underune cannot apply.');
  let appHeader: string | null = null;
  if (hdr & VCD_APPHEADER) appHeader = Buffer.from(r.bytes(r.varint())).toString('latin1');
  let firstWindow: VcdiffInfo['firstWindow'] = null;
  if (r.pos < r.end) {
    const ind = r.byte();
    let sourceEnd = 0;
    if (ind & (VCD_SOURCE | VCD_TARGET)) {
      const len = r.varint();
      const pos = r.varint();
      sourceEnd = pos + len;
    }
    firstWindow = { usesSource: (ind & VCD_SOURCE) !== 0, sourceEnd, hasChecksum: (ind & VCD_ADLER32) !== 0 };
  }
  return { secondaryCompressor, appHeader, firstWindow };
}

export interface DecodeOptions {
  /** Stop after this many windows (used to test whether a source matches). */
  maxWindows?: number;
  onProgress?: (decodedBytes: number) => void;
}

/**
 * Applies a VCDIFF patch to `source` and returns the result.
 * Throws PATCH_MISMATCH when the patch was made for a different source file.
 */
export async function decodeVcdiff(patch: Uint8Array, source: Uint8Array | null, opts: DecodeOptions = {}): Promise<Uint8Array> {
  const r = new Reader(patch);
  if (r.byte() !== 0xd6 || r.byte() !== 0xc3 || r.byte() !== 0xc4) throw corrupt('missing VCDIFF signature');
  if (r.byte() !== 0x00) throw new UnderuneError('UNSUPPORTED_FORMAT', 'This VCDIFF patch uses an unsupported version.');
  const hdr = r.byte();
  if (hdr & ~0x07) throw corrupt('unknown header flags');
  if (hdr & VCD_DECOMPRESS) r.byte(); // compressor id; only matters if a window actually uses it
  if (hdr & VCD_CODETABLE) throw new UnderuneError('UNSUPPORTED_FORMAT', 'This patch uses a custom VCDIFF code table, which Underune cannot apply.');
  if (hdr & VCD_APPHEADER) r.bytes(r.varint());

  let out = new Uint8Array(Math.max(1024, source ? source.length + 1024 : patch.length * 4));
  let outLen = 0;
  const ensure = (need: number) => {
    if (need <= out.length) return;
    let cap = out.length;
    while (cap < need) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(out.subarray(0, outLen));
    out = next;
  };
  const near = new Array<number>(S_NEAR).fill(0);
  const same = new Array<number>(S_SAME * 256).fill(0);
  let windows = 0;

  while (r.pos < r.end) {
    if (opts.maxWindows !== undefined && windows >= opts.maxWindows) break;
    const winInd = r.byte();
    if (winInd & ~0x07) throw corrupt('unknown window flags');
    let segLen = 0;
    let seg: Uint8Array | null = null;
    if (winInd & (VCD_SOURCE | VCD_TARGET)) {
      if ((winInd & VCD_SOURCE) && (winInd & VCD_TARGET)) throw corrupt('window uses source and target at once');
      segLen = r.varint();
      const segPos = r.varint();
      if (winInd & VCD_SOURCE) {
        if (!source) throw new UnderuneError('PATCH_MISMATCH', 'This patch needs the original file to be applied to.');
        if (segPos + segLen > source.length) {
          throw new UnderuneError('PATCH_MISMATCH', 'This patch was made for a different (larger) version of the file.', {
            hint: 'The mod may target another game version or another chapter.'
          });
        }
        seg = source.subarray(segPos, segPos + segLen);
      } else {
        if (segPos + segLen > outLen) throw corrupt('target segment out of range');
        seg = out.slice(segPos, segPos + segLen);
      }
    }
    const encLen = r.varint();
    const encStart = r.pos;
    const targetLen = r.varint();
    const deltaInd = r.byte();
    const dataLen = r.varint();
    const instLen = r.varint();
    const addrLen = r.varint();
    if (deltaInd !== 0) {
      throw new UnderuneError('UNSUPPORTED_FORMAT', 'This patch uses xdelta3 secondary compression, which the built-in patcher does not support.', {
        hint: 'Set the path to xdelta3.exe in Settings → Mods to apply this kind of patch.'
      });
    }
    const checksum = winInd & VCD_ADLER32 ? r.u32be() : null;
    const data = r.bytes(dataLen);
    const inst = r.bytes(instLen);
    const addr = r.bytes(addrLen);
    const expectedEnc =
      1 + sizeofVarint(targetLen) + sizeofVarint(dataLen) + sizeofVarint(instLen) + sizeofVarint(addrLen) + dataLen + instLen + addrLen + (checksum !== null ? 4 : 0);
    if (encLen !== expectedEnc || r.pos - encStart !== encLen) throw corrupt('incorrect window length');

    ensure(outLen + targetLen);
    const base = outLen;
    let t = 0;
    let dp = 0;
    let ap = 0;
    let ip = 0;
    near.fill(0);
    same.fill(0);
    let nextSlot = 0;
    const readSize = (): number => {
      let v = 0;
      for (let i = 0; i < 10; i++) {
        if (ip >= inst.length) throw corrupt('instruction size missing');
        const b = inst[ip++];
        v = v * 128 + (b & 0x7f);
        if ((b & 0x80) === 0) return v;
      }
      throw corrupt('instruction size too long');
    };
    const readAddrVarint = (): number => {
      let v = 0;
      for (let i = 0; i < 10; i++) {
        if (ap >= addr.length) throw corrupt('address missing');
        const b = addr[ap++];
        v = v * 128 + (b & 0x7f);
        if ((b & 0x80) === 0) return v;
      }
      throw corrupt('address too long');
    };
    const decodeAddress = (mode: number, here: number): number => {
      let a: number;
      if (mode === 0) a = readAddrVarint();
      else if (mode === 1) a = here - readAddrVarint();
      else if (mode - 2 < S_NEAR) a = near[mode - 2] + readAddrVarint();
      else {
        const m = mode - (2 + S_NEAR);
        if (m >= S_SAME || ap >= addr.length) throw corrupt('invalid address mode');
        a = same[m * 256 + addr[ap++]];
      }
      near[nextSlot] = a;
      nextSlot = (nextSlot + 1) % S_NEAR;
      same[a % (S_SAME * 256)] = a;
      return a;
    };
    const exec = (type: number, size: number, mode: number) => {
      if (t + size > targetLen) throw corrupt('instruction writes past the window');
      if (type === ADD) {
        if (dp + size > data.length) throw corrupt('ADD data missing');
        out.set(data.subarray(dp, dp + size), base + t);
        dp += size;
      } else if (type === RUN) {
        if (dp >= data.length) throw corrupt('RUN data missing');
        out.fill(data[dp++], base + t, base + t + size);
      } else if (type === COPY) {
        const here = segLen + t;
        const a = decodeAddress(mode, here);
        if (a < 0 || a >= here) throw corrupt('COPY address out of range');
        if (a + size <= segLen) {
          out.set(seg!.subarray(a, a + size), base + t);
        } else {
          for (let i = 0; i < size; i++) {
            const src = a + i;
            out[base + t + i] = src < segLen ? seg![src] : out[base + (src - segLen)];
          }
        }
      }
      t += size;
    };
    while (ip < inst.length) {
      const e = CODE_TABLE[inst[ip++]];
      if (e.t1 !== NOOP) exec(e.t1, e.s1 === 0 ? readSize() : e.s1, e.m1);
      if (e.t2 !== NOOP) exec(e.t2, e.s2 === 0 ? readSize() : e.s2, e.m2);
    }
    if (t !== targetLen) throw corrupt('window size mismatch');
    if (checksum !== null && adler32(out, base, base + targetLen) !== checksum) {
      throw new UnderuneError('PATCH_MISMATCH', 'This patch does not match your game file (checksum mismatch).', {
        hint: 'It was probably made for a different game version, a different chapter, or for an already-modded file.'
      });
    }
    outLen += targetLen;
    windows++;
    opts.onProgress?.(outLen);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return out.subarray(0, outLen);
}

/**
 * Checks whether a patch fits a candidate source file by decoding only its
 * first window. 'match' requires a verified checksum.
 */
export async function probePatchSource(patch: Uint8Array, source: Uint8Array): Promise<'match' | 'mismatch' | 'unknown'> {
  let info: VcdiffInfo;
  try {
    info = inspectVcdiff(patch);
  } catch {
    return 'mismatch';
  }
  if (!info.firstWindow) return 'unknown';
  if (info.firstWindow.usesSource && info.firstWindow.sourceEnd > source.length) return 'mismatch';
  try {
    await decodeVcdiff(patch, source, { maxWindows: 1 });
    return info.firstWindow.hasChecksum ? 'match' : 'unknown';
  } catch (err) {
    if (err instanceof UnderuneError && err.code === 'PATCH_MISMATCH') return 'mismatch';
    if (err instanceof UnderuneError && err.code === 'UNSUPPORTED_FORMAT' && /secondary compression/.test(err.message)) return 'unknown';
    return 'mismatch';
  }
}

// =========================================================================
// Encoder - creates standard VCDIFF patches (readable by xdelta3).
// Greedy block matching: index the source with a rolling hash, then scan the
// target for long matches (COPY) and keep everything else as literals (ADD).
// =========================================================================

const BLOCK = 32;
const STRIDE = 16;
const MIN_MATCH = 40;

function writeVarint(arr: number[], v: number): void {
  const bytes: number[] = [];
  bytes.push(v % 128);
  v = Math.floor(v / 128);
  while (v > 0) {
    bytes.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  for (let i = bytes.length - 1; i >= 0; i--) arr.push(bytes[i]);
}

const hashBlock = (buf: Uint8Array, pos: number): number => {
  let h = 0;
  for (let i = 0; i < BLOCK; i++) h = (Math.imul(h, 31) + buf[pos + i]) >>> 0;
  return h;
};

export interface EncodeResult {
  patch: Uint8Array;
  copiedBytes: number;
  addedBytes: number;
}

export async function encodeVcdiff(source: Uint8Array, target: Uint8Array, opts: { windowSize?: number } = {}): Promise<EncodeResult> {
  const windowSize = opts.windowSize ?? 8 * 1024 * 1024;
  // --- index the source -------------------------------------------------
  const positions = Math.max(1, Math.floor(source.length / STRIDE));
  const bits = Math.min(24, Math.max(12, Math.ceil(Math.log2(positions)) + 1));
  const mask = (1 << bits) - 1;
  const table = new Int32Array(1 << bits).fill(-1);
  for (let p = 0; p + BLOCK <= source.length; p += STRIDE) {
    table[hashBlock(source, p) & mask] = p;
    if ((p & 0x3fffff) === 0) await new Promise((r) => setImmediate(r));
  }
  // BLOCK-byte rolling hash: h = sum(b[i] * 31^(BLOCK-1-i))
  let powOut = 1;
  for (let i = 0; i < BLOCK - 1; i++) powOut = Math.imul(powOut, 31) >>> 0;

  const chunks: Uint8Array[] = [new Uint8Array([0xd6, 0xc3, 0xc4, 0x00, 0x00])];
  let copiedBytes = 0;
  let addedBytes = 0;

  for (let wStart = 0; wStart < target.length || (wStart === 0 && target.length === 0); wStart += windowSize) {
    const wEnd = Math.min(target.length, wStart + windowSize);
    type Op = { kind: 'add'; start: number; end: number } | { kind: 'copy'; src: number; len: number };
    const ops: Op[] = [];
    let literalStart = wStart;
    let t = wStart;
    let h = t + BLOCK <= wEnd ? hashBlock(target, t) : 0;
    let lastSrcEnd = -1;
    while (t + BLOCK <= wEnd) {
      let matchSrc = -1;
      let matchLen = 0;
      // Prefer continuing right after the previous copy (cheap and common).
      if (lastSrcEnd >= 0 && lastSrcEnd + BLOCK <= source.length && source[lastSrcEnd] === target[t]) {
        let l = 0;
        while (t + l < wEnd && lastSrcEnd + l < source.length && source[lastSrcEnd + l] === target[t + l]) l++;
        if (l >= MIN_MATCH) {
          matchSrc = lastSrcEnd;
          matchLen = l;
        }
      }
      if (matchSrc < 0) {
        const cand = table[h & mask];
        if (cand >= 0 && source[cand] === target[t]) {
          let l = 0;
          while (t + l < wEnd && cand + l < source.length && source[cand + l] === target[t + l]) l++;
          if (l >= MIN_MATCH) {
            matchSrc = cand;
            matchLen = l;
          }
        }
      }
      if (matchSrc >= 0) {
        // extend backwards into pending literals
        let back = 0;
        while (t - back - 1 >= literalStart && matchSrc - back - 1 >= 0 && source[matchSrc - back - 1] === target[t - back - 1]) back++;
        const start = t - back;
        if (start > literalStart) ops.push({ kind: 'add', start: literalStart, end: start });
        ops.push({ kind: 'copy', src: matchSrc - back, len: matchLen + back });
        copiedBytes += matchLen + back;
        t += matchLen;
        lastSrcEnd = matchSrc + matchLen;
        literalStart = t;
        if (t + BLOCK <= wEnd) h = hashBlock(target, t);
        continue;
      }
      // roll the hash one byte forward
      if (t + BLOCK < wEnd) h = (Math.imul((h - Math.imul(target[t], powOut)) >>> 0, 31) + target[t + BLOCK]) >>> 0;
      t++;
      if ((t & 0xfffff) === 0) await new Promise((r) => setImmediate(r));
    }
    if (literalStart < wEnd) ops.push({ kind: 'add', start: literalStart, end: wEnd });

    // --- encode the window ------------------------------------------------
    let copyCount = 0;
    let segStart = Number.MAX_SAFE_INTEGER;
    let segEnd = 0;
    for (const o of ops) {
      if (o.kind !== 'copy') continue;
      copyCount++;
      if (o.src < segStart) segStart = o.src;
      if (o.src + o.len > segEnd) segEnd = o.src + o.len;
    }
    if (copyCount === 0) segStart = 0;
    const instArr: number[] = [];
    const addrArr: number[] = [];
    let dataParts: Uint8Array[] = [];
    let dataLen = 0;
    for (const op of ops) {
      if (op.kind === 'add') {
        const size = op.end - op.start;
        if (size >= 1 && size <= 17) instArr.push(1 + size);
        else {
          instArr.push(1);
          writeVarint(instArr, size);
        }
        dataParts.push(target.subarray(op.start, op.end));
        dataLen += size;
        addedBytes += size;
      } else {
        if (op.len >= 4 && op.len <= 18) instArr.push(20 + (op.len - 4));
        else {
          instArr.push(19);
          writeVarint(instArr, op.len);
        }
        writeVarint(addrArr, op.src - segStart); // VCD_SELF mode
      }
    }
    const data = new Uint8Array(dataLen);
    let off = 0;
    for (const p of dataParts) {
      data.set(p, off);
      off += p.length;
    }
    dataParts = [];
    const targetLen = wEnd - wStart;
    const checksum = adler32(target, wStart, wEnd);
    const enc: number[] = [];
    writeVarint(enc, targetLen);
    enc.push(0); // delta indicator: no secondary compression
    writeVarint(enc, data.length);
    writeVarint(enc, instArr.length);
    writeVarint(enc, addrArr.length);
    enc.push((checksum >>> 24) & 0xff, (checksum >>> 16) & 0xff, (checksum >>> 8) & 0xff, checksum & 0xff);
    const encLen = enc.length + data.length + instArr.length + addrArr.length;
    const head: number[] = [];
    if (copyCount > 0) {
      head.push(VCD_SOURCE | VCD_ADLER32);
      writeVarint(head, segEnd - segStart);
      writeVarint(head, segStart);
    } else {
      head.push(VCD_ADLER32);
    }
    writeVarint(head, encLen);
    chunks.push(Uint8Array.from(head), Uint8Array.from(enc), data, Uint8Array.from(instArr), Uint8Array.from(addrArr));
    if (target.length === 0) break;
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const patch = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    patch.set(c, p);
    p += c.length;
  }
  return { patch, copiedBytes, addedBytes };
}
/* Made by Crumbs + 21kid */
