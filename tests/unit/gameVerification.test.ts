import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { GAMES } from '../../src/shared/games';
import { detectDisplayVersion, readGameMakerInfo } from '../../src/main/games/gamemaker';
import { verifyInstallation } from '../../src/main/games/verifier';
import { makeDataWin, makeDeltaruneInstall, makeTempDir, makeUndertaleInstall, writeFile } from '../helpers/fixtures';

let tmp: ReturnType<typeof makeTempDir>;
beforeEach(() => (tmp = makeTempDir()));
afterEach(() => tmp.cleanup());

describe('GameMaker data.win reader', () => {
  it('reads GEN8 fields and the string table', async () => {
    const p = join(tmp.dir, 'data.win');
    writeFile(p, makeDataWin({ name: 'DELTARUNE', displayName: 'DELTARUNE Chapter 2', builtAtUnix: 1_785_394_943, strings: ['1.52', '1.40', '(C) Toby Fox'] }));
    const info = await readGameMakerInfo(p, { strings: true });
    expect(info.gen8.name).toBe('DELTARUNE');
    expect(info.gen8.displayName).toBe('DELTARUNE Chapter 2');
    expect(info.gen8.bytecodeVersion).toBe(17);
    expect(info.gen8.builtAt).toBe(new Date(1_785_394_943 * 1000).toISOString());
    expect(info.strings).toContain('1.52');
    expect(detectDisplayVersion(info.strings)).toBe('1.52');
  });

  it('rejects files that are not GameMaker data', async () => {
    const p = join(tmp.dir, 'data.win');
    writeFile(p, Buffer.from('PK\u0003\u0004 definitely a zip file, not a data.win'));
    await expect(readGameMakerInfo(p)).rejects.toThrow(/FORM/);
  });

  it('never reports a version without the copyright marker', () => {
    expect(detectDisplayVersion(['1.52', 'hello'])).toBeNull();
    expect(detectDisplayVersion(['(C) Toby Fox 2015-2017', '1.08', '2.5'])).toBe('1.08');
  });
});

describe('Installation verification', () => {
  it('accepts a complete Undertale folder and reads its version', async () => {
    const dir = makeUndertaleInstall(join(tmp.dir, 'Undertale'));
    const r = await verifyInstallation(GAMES.undertale, dir, { manual: false });
    expect(r.status).toBe('installed');
    expect(r.version.displayVersion).toBe('1.08');
    expect(r.executable).toBe(join(dir, 'UNDERTALE.exe'));
  });

  it('does not treat an empty folder as installed', async () => {
    const dir = join(tmp.dir, 'Undertale');
    writeFile(join(dir, 'readme.txt'), 'just a folder');
    const r = await verifyInstallation(GAMES.undertale, dir, { manual: true });
    expect(r.status).toBe('invalid-path');
  });

  it('reports missing executable and missing data separately', async () => {
    const noExe = makeUndertaleInstall(join(tmp.dir, 'a'), { withExe: false });
    expect((await verifyInstallation(GAMES.undertale, noExe, { manual: false })).status).toBe('files-missing');
    const noData = makeUndertaleInstall(join(tmp.dir, 'b'), { withData: false });
    const r = await verifyInstallation(GAMES.undertale, noData, { manual: false });
    expect(r.status).toBe('files-missing');
    expect(r.problems[0]).toMatch(/data\.win is missing/);
  });

  it('rejects a folder containing a different GameMaker game', async () => {
    const dir = makeDeltaruneInstall(join(tmp.dir, 'DELTARUNE'));
    // Pretend it is Undertale by renaming the exe: data.win still says DELTARUNE
    writeFile(join(dir, 'UNDERTALE.exe'), 'MZ');
    const r = await verifyInstallation(GAMES.undertale, dir, { manual: true });
    expect(r.status).toBe('invalid-path');
    expect(r.problems[0]).toMatch(/different GameMaker game/);
  });

  it('rejects a path that does not exist', async () => {
    const r = await verifyInstallation(GAMES.deltarune, join(tmp.dir, 'nope'), { manual: true });
    expect(r.status).toBe('invalid-path');
  });

  it('detects Deltarune chapters, titles from game data, and the version', async () => {
    const dir = makeDeltaruneInstall(join(tmp.dir, 'DELTARUNE'), { chapters: [1, 2, 3, 4, 5] });
    const r = await verifyInstallation(GAMES.deltarune, dir, { manual: false });
    expect(r.status).toBe('installed');
    expect(r.chapters.map((c) => c.number)).toEqual([1, 2, 3, 4, 5]);
    expect(r.chapters[1].title).toBe("A Cyber's World");
    expect(r.chapters[4].title).toBeNull(); // chapter 5 is not named by the installed data
    expect(r.chapters[2].displayName).toBe('DELTARUNE Chapter 3');
    expect(r.version.displayVersion).toBe('1.52');
  });

  it('only shows chapter titles that the installed chapter select contains', async () => {
    const dir = makeDeltaruneInstall(join(tmp.dir, 'DELTARUNE'), { chapters: [1, 2] });
    const r = await verifyInstallation(GAMES['deltarune-demo'], dir, { manual: false });
    expect(r.chapters.map((c) => c.title)).toEqual(['The Beginning', "A Cyber's World"]);
  });

  it('marks a chapter with a damaged data.win as unavailable', async () => {
    const dir = makeDeltaruneInstall(join(tmp.dir, 'DELTARUNE'), { chapters: [1, 2, 3], brokenChapter: 3 });
    const r = await verifyInstallation(GAMES.deltarune, dir, { manual: false });
    const ch3 = r.chapters.find((c) => c.number === 3)!;
    expect(ch3.available).toBe(false);
    expect(ch3.reason).toMatch(/could not be read/);
    expect(r.status).toBe('installed');
  });

  it('reports a Deltarune folder with no chapter data as files-missing', async () => {
    const dir = makeDeltaruneInstall(join(tmp.dir, 'DELTARUNE'), { chapters: [1] });
    rmSync(join(dir, 'chapter1_windows', 'data.win'));
    const r = await verifyInstallation(GAMES.deltarune, dir, { manual: false });
    expect(r.status).toBe('files-missing');
  });

  it('keeps the demo and the full game apart when folders are chosen manually', async () => {
    const demoLike = makeDeltaruneInstall(join(tmp.dir, 'demo'), { chapters: [1, 2] });
    const asFull = await verifyInstallation(GAMES.deltarune, demoLike, { manual: true });
    expect(asFull.status).toBe('needs-verification');
    expect(asFull.problems.join(' ')).toMatch(/Deltarune Demo/);
    expect((await verifyInstallation(GAMES['deltarune-demo'], demoLike, { manual: true })).status).toBe('installed');

    const fullLike = makeDeltaruneInstall(join(tmp.dir, 'full'), { chapters: [1, 2, 3, 4] });
    const asDemo = await verifyInstallation(GAMES['deltarune-demo'], fullLike, { manual: true });
    expect(asDemo.status).toBe('needs-verification');
  });
});
/* Made by Crumbs + 21kid */
