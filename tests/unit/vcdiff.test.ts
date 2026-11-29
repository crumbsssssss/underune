import { describe, expect, it } from 'vitest';
import { adler32, decodeVcdiff, encodeVcdiff, inspectVcdiff, probePatchSource } from '../../src/main/mods/vcdiff';

/** Deterministic pseudo-random bytes (no Math.random in tests). */
function bytes(n: number, seed = 1): Uint8Array {
  const out = new Uint8Array(n);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('adler32', () => {
  it('matches the reference value for "Wikipedia"', () => {
    expect(adler32(new TextEncoder().encode('Wikipedia'))).toBe(0x11e60398);
  });
});

describe('VCDIFF encode/decode', () => {
  it('round-trips a modded file with insertions, deletions and edits', async () => {
    const source = bytes(1_500_000, 7);
    const target = concat(
      source.subarray(0, 300_000),
      new TextEncoder().encode('* This text was changed by a mod.'),
      source.subarray(300_000, 700_000),
      source.subarray(705_000, 1_400_000), // 5 KB deleted
      bytes(20_000, 99) // new data appended
    );
    target[1000] ^= 0xff; // single byte edit
    const { patch, copiedBytes, addedBytes } = await encodeVcdiff(source, target);
    expect(patch.length).toBeLessThan(target.length / 20);
    expect(copiedBytes + addedBytes).toBe(target.length);
    const result = await decodeVcdiff(patch, source);
    expect(Buffer.from(result).equals(Buffer.from(target))).toBe(true);
  });

  it('handles many small windows and empty targets', async () => {
    const source = bytes(300_000, 3);
    const target = concat(bytes(1000, 5), source.subarray(10_000, 290_000));
    const { patch } = await encodeVcdiff(source, target, { windowSize: 64 * 1024 });
    expect(Buffer.from(await decodeVcdiff(patch, source)).equals(Buffer.from(target))).toBe(true);
    const empty = await encodeVcdiff(source, new Uint8Array(0));
    expect((await decodeVcdiff(empty.patch, source)).length).toBe(0);
  });

  it('detects a patch applied to the wrong file', async () => {
    const source = bytes(200_000, 11);
    const target = concat(source.subarray(0, 100_000), bytes(500, 2), source.subarray(100_000));
    const { patch } = await encodeVcdiff(source, target);
    const other = bytes(200_000, 12);
    await expect(decodeVcdiff(patch, other)).rejects.toMatchObject({ code: 'PATCH_MISMATCH' });
    await expect(decodeVcdiff(patch, source.subarray(0, 50_000))).rejects.toMatchObject({ code: 'PATCH_MISMATCH' });
    expect(await probePatchSource(patch, source)).toBe('match');
    expect(await probePatchSource(patch, other)).toBe('mismatch');
  });

  it('rejects damaged patches and explains unsupported xdelta3 features', async () => {
    await expect(decodeVcdiff(new Uint8Array([1, 2, 3, 4]), null)).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
    const source = bytes(50_000, 4);
    const { patch } = await encodeVcdiff(source, source);
    const truncated = patch.subarray(0, patch.length - 3);
    await expect(decodeVcdiff(truncated, source)).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
    // window with secondary compression (delta indicator != 0)
    const secondary = Uint8Array.from([0xd6, 0xc3, 0xc4, 0x00, 0x01, 0x02, 0x00, 0x05, 0x01, 0x01, 0x00, 0x00, 0x00]);
    await expect(decodeVcdiff(secondary, null)).rejects.toThrow(/secondary compression/);
    expect(inspectVcdiff(secondary).secondaryCompressor).toBe(2);
  });

  it('decodes RUN, overlapping COPY and the here/same/near address modes (hand-built patch)', async () => {
    // Target built by: RUN 5×'a', ADD "abc", COPY 6 (mode HERE, overlapping),
    // COPY 4 (mode SAME 0), COPY 4 (mode NEAR 0, +1).
    const expected = 'aaaaa' + 'abc' + 'abcabc' + 'abca' + 'bcab';
    const target = new TextEncoder().encode(expected);
    const data = [0x61, 0x61, 0x62, 0x63]; // 'a' for RUN, then "abc" for ADD
    const inst = [0x00, 0x05, 0x04, 38, 116, 52]; // RUN size(varint 5), ADD3, COPY6 mode1, COPY4 mode6, COPY4 mode2
    const addr = [3, 5, 1]; // here-3 = 5; same[5]; near[0]+1 = 6
    const ck = adler32(target);
    const enc = [target.length, 0x00, data.length, inst.length, addr.length, (ck >>> 24) & 255, (ck >>> 16) & 255, (ck >>> 8) & 255, ck & 255, ...data, ...inst, ...addr];
    const patch = Uint8Array.from([0xd6, 0xc3, 0xc4, 0x00, 0x00, 0x04 /* VCD_ADLER32 */, enc.length, ...enc]);
    const out = await decodeVcdiff(patch, null);
    expect(new TextDecoder().decode(out)).toBe(expected);
  });
});
/* Made by Crumbs + 21kid */
