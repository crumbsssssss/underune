/**
 * Deterministic test fixtures.
 *
 * Everything is created inside a fresh temporary folder per test, so tests
 * never read or modify a real Steam installation or real game files.
 * The fake data.win files are tiny but structurally valid GameMaker files
 * (FORM container with GEN8 + STRG chunks), so the real parsers are tested.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export function makeTempDir(prefix = 'underune-test-'): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

export function writeFile(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

export interface DataWinSpec {
  name: string;
  displayName: string;
  bytecode?: number;
  builtAtUnix?: number;
  steamAppId?: number;
  strings?: string[];
}

/** Builds a minimal but valid GameMaker data.win (FORM { GEN8, STRG }). */
export function makeDataWin(spec: DataWinSpec): Buffer {
  const strings = [spec.name, spec.displayName, ...(spec.strings ?? [])];
  const gen8Size = 128;
  const formHeader = 8;
  const gen8Start = formHeader + 8; // after "GEN8"+size
  const strgHeaderStart = gen8Start + gen8Size;
  const strgStart = strgHeaderStart + 8;
  const pointerTableSize = 4 + strings.length * 4;

  // Lay out string entries: [u32 length][utf8 bytes][0]
  const entries: Buffer[] = [];
  const lengthOffsets: number[] = [];
  let cursor = strgStart + pointerTableSize;
  for (const s of strings) {
    const bytes = Buffer.from(s, 'utf8');
    const entry = Buffer.alloc(4 + bytes.length + 1);
    entry.writeUInt32LE(bytes.length, 0);
    bytes.copy(entry, 4);
    lengthOffsets.push(cursor);
    entries.push(entry);
    cursor += entry.length;
  }
  const strgContent = Buffer.alloc(pointerTableSize);
  strgContent.writeUInt32LE(strings.length, 0);
  lengthOffsets.forEach((off, i) => strgContent.writeUInt32LE(off, 4 + i * 4));
  const strgPayload = Buffer.concat([strgContent, ...entries]);

  const gen8 = Buffer.alloc(gen8Size);
  gen8.writeUInt8(0, 0);
  gen8.writeUInt8(spec.bytecode ?? 17, 1);
  gen8.writeUInt32LE(lengthOffsets[0] + 4, 40); // name -> string content
  gen8.writeUInt32LE(2, 44);
  gen8.writeUInt32LE(640, 60);
  gen8.writeUInt32LE(480, 64);
  gen8.writeBigUInt64LE(BigInt(spec.builtAtUnix ?? 1_785_000_000), 92);
  gen8.writeUInt32LE(lengthOffsets[1] + 4, 100); // display name
  gen8.writeInt32LE(spec.steamAppId ?? 0, 120);

  const gen8Chunk = Buffer.concat([Buffer.from('GEN8'), u32(gen8Size), gen8]);
  const strgChunk = Buffer.concat([Buffer.from('STRG'), u32(strgPayload.length), strgPayload]);
  const body = Buffer.concat([gen8Chunk, strgChunk]);
  return Buffer.concat([Buffer.from('FORM'), u32(body.length), body]);
}

function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n, 0);
  return b;
}

export function makeUndertaleInstall(dir: string, opts: { version?: string; withExe?: boolean; withData?: boolean } = {}): string {
  if (opts.withExe !== false) writeFile(join(dir, 'UNDERTALE.exe'), Buffer.from('MZ fake undertale runner'));
  if (opts.withData !== false) {
    writeFile(
      join(dir, 'data.win'),
      makeDataWin({ name: 'UNDERTALE', displayName: 'UNDERTALE', bytecode: 16, steamAppId: -391540, strings: [opts.version ?? '1.08', 'version', ' (C) Toby Fox 2015-2017'] })
    );
  }
  writeFile(join(dir, 'mus_ruins.ogg'), Buffer.from('OggS original ruins'));
  writeFile(join(dir, 'mus_menu0.ogg'), Buffer.from('OggS original menu'));
  writeFile(join(dir, 'options.ini'), '');
  return dir;
}

export const DELTARUNE_TITLES = ['The Beginning', "A Cyber's World", 'Late Night', 'Prophecy'];

export function makeDeltaruneInstall(dir: string, opts: { chapters?: number[]; version?: string; brokenChapter?: number } = {}): string {
  const chapters = opts.chapters ?? [1, 2, 3, 4, 5];
  writeFile(join(dir, 'DELTARUNE.exe'), Buffer.from('MZ fake deltarune runner'));
  writeFile(
    join(dir, 'data.win'),
    makeDataWin({ name: 'DELTARUNE', displayName: 'DELTARUNE', strings: [...DELTARUNE_TITLES.slice(0, Math.max(...chapters, 0)), '-game data.win', '(C) Toby Fox 2018-2026'] })
  );
  for (const n of chapters) {
    const chapterDir = join(dir, `chapter${n}_windows`);
    if (n === opts.brokenChapter) {
      writeFile(join(chapterDir, 'data.win'), Buffer.from('this is not a gamemaker file'));
    } else {
      writeFile(
        join(chapterDir, 'data.win'),
        makeDataWin({ name: 'DELTARUNE', displayName: `DELTARUNE Chapter ${n}`, strings: [opts.version ?? '1.52', ' (C) Toby Fox 2018-2026 '] })
      );
    }
    writeFile(join(chapterDir, 'audiogroup1.dat'), Buffer.from(`audio group ch${n}`));
    writeFile(join(chapterDir, 'lang', 'lang_ja.json'), JSON.stringify({ ch: n }));
  }
  writeFile(join(dir, 'mus', 'legend.ogg'), Buffer.from('OggS legend'));
  return dir;
}

export interface FakeLibrary {
  path: string;
  label?: string;
  apps: Record<number, { installDir: string; buildId?: string; stateFlags?: number; listedOnly?: boolean; damaged?: boolean }>;
}

/** Writes libraryfolders.vdf + appmanifest_*.acf files for a fake Steam client. */
export function makeSteamRoot(root: string, libraries: FakeLibrary[], format: 'new' | 'old' = 'new'): string {
  mkdirSync(join(root, 'steamapps'), { recursive: true });
  let vdf: string;
  if (format === 'new') {
    vdf = '"libraryfolders"\n{\n';
    libraries.forEach((lib, i) => {
      vdf += `\t"${i}"\n\t{\n\t\t"path"\t\t"${lib.path.replace(/\\/g, '\\\\')}"\n\t\t"label"\t\t"${lib.label ?? ''}"\n\t\t"apps"\n\t\t{\n`;
      for (const id of Object.keys(lib.apps)) vdf += `\t\t\t"${id}"\t\t"1000"\n`;
      vdf += '\t\t}\n\t}\n';
    });
    vdf += '}\n';
  } else {
    vdf = '"LibraryFolders"\n{\n\t"TimeNextStatsReport"\t\t"1234567890"\n\t"ContentStatsID"\t\t"-1"\n';
    libraries.forEach((lib, i) => {
      if (i === 0) return;
      vdf += `\t"${i}"\t\t"${lib.path.replace(/\\/g, '\\\\')}"\n`;
    });
    vdf += '}\n';
  }
  writeFile(join(root, 'steamapps', 'libraryfolders.vdf'), vdf);
  for (const lib of libraries) {
    mkdirSync(join(lib.path, 'steamapps', 'common'), { recursive: true });
    for (const [id, app] of Object.entries(lib.apps)) {
      if (app.listedOnly) continue;
      const manifest = app.damaged
        ? '"AppState"\n{\n\t"appid"\t\t"' + id + '"\n\t"installdir"\t\t"' // unterminated -> parse error
        : `"AppState"\n{\n\t"appid"\t\t"${id}"\n\t"Universe"\t\t"1"\n\t"name"\t\t"Fixture ${id}"\n\t"StateFlags"\t\t"${app.stateFlags ?? 4}"\n\t"installdir"\t\t"${app.installDir}"\n\t"LastUpdated"\t\t"1794310416"\n\t"SizeOnDisk"\t\t"12345"\n\t"buildid"\t\t"${app.buildId ?? '1000'}"\n}\n`;
      writeFile(join(lib.path, 'steamapps', `appmanifest_${id}.acf`), manifest);
    }
  }
  return root;
}

/** Fake librarycache artwork for an app id (new per-app folder layout). */
export function makeSteamArtwork(root: string, appId: number): void {
  const dir = join(root, 'appcache', 'librarycache', String(appId));
  writeFile(join(dir, 'library_hero.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
  writeFile(join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}
/* Made by Crumbs + 21kid */
