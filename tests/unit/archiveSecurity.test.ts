import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openArchive, parseSevenZipListing } from '../../src/main/mods/archive';
import { normalizeArchivePath } from '../../src/shared/fileRules';
import { makeTempDir } from '../helpers/fixtures';
import { write7z, writeZip } from '../helpers/zip';

let tmp: ReturnType<typeof makeTempDir>;
beforeEach(() => (tmp = makeTempDir()));
afterEach(() => tmp.cleanup());

describe('archive path rules', () => {
  it.each([
    ['../evil.dll', 'path traversal ("..")'],
    ['music/../../evil', 'path traversal ("..")'],
    ['/etc/passwd', 'absolute path'],
    ['C:\\Windows\\evil.exe', 'absolute path'],
    ['\\\\server\\share\\x', 'absolute path'],
    ['mods/CON.txt', 'reserved device name'],
    ['bad\u0001name', 'control characters in path'],
    ['what?.ogg', 'invalid characters in path'],
    ['trailing. ', 'name ends with a space or dot']
  ])('rejects %s', (input, reason) => {
    const r = normalizeArchivePath(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });

  it('normalises backslashes, "./" segments and double slashes', () => {
    expect(normalizeArchivePath('Mod\\./chapter2_windows//lang\\lang_ja.json')).toEqual({ ok: true, path: 'Mod/chapter2_windows/lang/lang_ja.json' });
  });
});

describe('ZIP archives', () => {
  it('lists and extracts a normal mod archive', async () => {
    const zip = writeZip(join(tmp.dir, 'mod.zip'), [
      { name: 'My Mod/', data: '' },
      { name: 'My Mod/mus_ruins.ogg', data: 'OggS new music', deflate: true },
      { name: 'My Mod/readme.txt', data: 'hello' }
    ]);
    const a = await openArchive(zip);
    expect(a.format).toBe('zip');
    expect(a.entries.map((e) => e.path)).toEqual(['My Mod/mus_ruins.ogg', 'My Mod/readme.txt']);
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    const out = await a.extract(['My Mod/mus_ruins.ogg'], join(tmp.dir, 'x'));
    expect(readFileSync(out.get('My Mod/mus_ruins.ogg')!, 'utf8')).toBe('OggS new music');
    await a.close();
  });

  it('rejects archives with path traversal before extracting anything', async () => {
    const zip = writeZip(join(tmp.dir, 'evil.zip'), [
      { name: 'ok.ogg', data: 'fine' },
      { name: '../../outside.txt', data: 'pwned' }
    ]);
    await expect(openArchive(zip)).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE' });
    expect(existsSync(join(tmp.dir, '..', 'outside.txt'))).toBe(false);
  });

  it('rejects absolute paths, symlinks and duplicate names', async () => {
    await expect(openArchive(writeZip(join(tmp.dir, 'a.zip'), [{ name: 'C:/Windows/System32/x.dll', data: 'x' }]))).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE' });
    await expect(openArchive(writeZip(join(tmp.dir, 'b.zip'), [{ name: 'link', data: '/etc/passwd', unixMode: 0o120777 }]))).rejects.toThrow(/unsafe entries/);
    await expect(
      openArchive(writeZip(join(tmp.dir, 'c.zip'), [{ name: 'Data.win', data: '1' }, { name: 'data.WIN', data: '2' }]))
    ).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE' });
  });

  it('rejects password-protected archives', async () => {
    await expect(openArchive(writeZip(join(tmp.dir, 'p.zip'), [{ name: 'x.ogg', data: 'x', encrypted: true }]))).rejects.toThrow(/password/);
  });

  it('rejects zip bombs (extreme compression ratios)', async () => {
    const zip = writeZip(join(tmp.dir, 'bomb.zip'), [{ name: 'zeros.bin', data: Buffer.alloc(4 * 1024 * 1024), deflate: true }]);
    await expect(openArchive(zip, { maxEntries: 100, maxExtractedBytes: 1e9, maxCompressionRatio: 50, ratioCheckMinBytes: 1024 * 1024 })).rejects.toMatchObject({
      code: 'UNSAFE_ARCHIVE',
      hint: expect.stringMatching(/zip bomb/)
    });
  });

  it('rejects archives that expand beyond the size limit', async () => {
    const zip = writeZip(join(tmp.dir, 'big.zip'), [{ name: 'a.bin', data: Buffer.alloc(2048) }, { name: 'b.bin', data: Buffer.alloc(2048) }]);
    await expect(openArchive(zip, { maxEntries: 100, maxExtractedBytes: 3000, maxCompressionRatio: 200, ratioCheckMinBytes: 1e9 })).rejects.toThrow(/more data/);
  });

  it('reports damaged and unknown files clearly', async () => {
    const truncated = join(tmp.dir, 'cut.zip');
    writeFileSync(truncated, Buffer.from('PK\u0003\u0004 truncated archive'));
    await expect(openArchive(truncated)).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
    const exe = join(tmp.dir, 'setup.exe');
    writeFileSync(exe, Buffer.from('MZ program'));
    await expect(openArchive(exe)).rejects.toThrow(/not a ZIP, 7z or RAR/);
  });
});

describe('7z archives (WebAssembly 7-Zip, in-memory)', () => {
  it('lists and extracts a real 7z archive', async () => {
    const p = await write7z(join(tmp.dir, 'mod.7z'), { 'pack/chapter2_windows/lang/lang_ja.json': '{"x":1}', 'pack/readme.md': '# hi' });
    const a = await openArchive(p);
    expect(a.format).toBe('7z');
    expect(a.entries.map((e) => e.path).sort()).toEqual(['pack/chapter2_windows/lang/lang_ja.json', 'pack/readme.md']);
    const out = await a.extract(['pack/chapter2_windows/lang/lang_ja.json'], join(tmp.dir, 'out'));
    expect(readFileSync(out.get('pack/chapter2_windows/lang/lang_ja.json')!, 'utf8')).toBe('{"x":1}');
    expect(readdirSync(join(tmp.dir, 'out', 'pack'))).toEqual(['chapter2_windows']); // only what was asked for
  });

  it('parses 7-Zip technical listings, including symlink markers', () => {
    const entries = parseSevenZipListing([
      '7-Zip header',
      '----------',
      'Path = a/b.txt',
      'Folder = -',
      'Size = 10',
      'Packed Size = 5',
      'Attributes = A',
      'Encrypted = -',
      '',
      'Path = a/link',
      'Folder = -',
      'Size = 4',
      'Attributes = A lrwxrwxrwx',
      ''
    ]);
    expect(entries).toEqual([
      { name: 'a/b.txt', isDirectory: false, isSymlink: false, encrypted: false, size: 10, compressedSize: 5 },
      { name: 'a/link', isDirectory: false, isSymlink: true, encrypted: false, size: 4, compressedSize: 0 }
    ]);
  });
});
/* Made by Crumbs + 21kid */
