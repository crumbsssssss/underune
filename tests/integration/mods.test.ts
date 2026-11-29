import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import type { GameId } from '../../src/shared/games';
import type { BrowseResult, ModSourceInfo, RemoteModDetails } from '../../src/shared/types';
import { createContext, fakeLocator, type TestContext } from '../helpers/context';
import { makeDataWin, makeDeltaruneInstall, makeSteamRoot, makeTempDir, makeUndertaleInstall, writeFile } from '../helpers/fixtures';
import { writeZip } from '../helpers/zip';
import { startServer, type TestServer } from '../helpers/server';
import { InstanceManager } from '../../src/main/instances/instanceManager';
import { TaskReporter } from '../../src/main/core/tasks';
import { silentLogger } from '../../src/main/core/logger';
import { DownloadManager } from '../../src/main/downloads/downloadManager';
import { SourceRegistry } from '../../src/main/sources/registry';
import type { ModProvider, ResolvedDownload } from '../../src/main/sources/types';
import { ModService, type ModMeta } from '../../src/main/mods/modService';
import { ModStore } from '../../src/main/mods/storage';
import { encodeVcdiff } from '../../src/main/mods/vcdiff';
import { BackupService } from '../../src/main/backups/backupService';
import { Launcher, type SpawnFn } from '../../src/main/launch/launcher';
import { SaveSwap } from '../../src/main/launch/saveSwap';
import { EventEmitter } from 'node:events';

let tmp: ReturnType<typeof makeTempDir>;
let ctx: TestContext;
let instances: InstanceManager;
let mods: ModService;
let backups: BackupService;
let server: TestServer;
let provider: FakeProvider;
let downloads: DownloadManager;
let ut: string;
let dr: string;

class FakeProvider implements ModProvider {
  readonly id = 'gamebanana' as const;
  files = new Map<string, { name: string; md5: string; addedAt: string }>();
  version = '1.0';
  constructor(private readonly base: string) {}
  info(): ModSourceInfo {
    return { id: 'gamebanana', name: 'Fake GameBanana', description: '', available: true, unavailableReason: null, sorts: [], supportsCategories: false, supportsSearch: true, homepage: null };
  }
  async browse(): Promise<BrowseResult> {
    return { items: [], page: 1, perPage: 10, total: 0, hasMore: false, notice: null };
  }
  async details(id: string, gameId: GameId): Promise<RemoteModDetails> {
    return {
      source: 'gamebanana', id, name: 'Remote Music Mod', summary: '', author: { id: '1', name: 'Tester', url: null, avatarUrl: null }, gameId,
      category: 'Music', version: this.version, thumbnailUrl: null, pageUrl: 'https://example.invalid/mod', createdAt: null, updatedAt: '2026-11-01T00:00:00.000Z',
      stats: { downloads: 12, likes: 3, views: 40 }, tags: [], kind: 'mod', hasContentWarning: false, isObsolete: false, description: '', images: [],
      files: [...this.files.entries()].map(([fid, f]) => ({ id: fid, fileName: f.name, sizeBytes: null, description: '', addedAt: f.addedAt, downloads: 1, md5: f.md5, sha256: null, sourceScan: 'ok', containsExecutable: false, label: null })),
      license: null, credits: [], changelog: [], requirements: [], knownIssues: [], compatibleVersions: []
    };
  }
  async categories() {
    return [];
  }
  async resolveDownload(_modId: string, fileId: string): Promise<ResolvedDownload> {
    const f = this.files.get(fileId)!;
    return { url: `${this.base}/${f.name}`, fileName: f.name, sizeBytes: null, checksum: { algorithm: 'md5', value: f.md5 }, sourceScan: 'ok', containsExecutable: false };
  }
}

const localMeta = (name: string): ModMeta => ({ source: 'local', sourceModId: name, sourceFileId: null, name, version: '1.0', author: 'Test', pageUrl: null, thumbnailUrl: null, remoteUpdatedAt: null });
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');

beforeEach(async () => {
  tmp = makeTempDir();
  const root = join(tmp.dir, 'Steam');
  makeUndertaleInstall(join(root, 'steamapps', 'common', 'Undertale'));
  makeDeltaruneInstall(join(root, 'steamapps', 'common', 'DELTARUNE'));
  makeSteamRoot(root, [{ path: root, apps: { 391540: { installDir: 'Undertale' }, 1671210: { installDir: 'DELTARUNE' } } }]);
  ctx = createContext(tmp.dir, fakeLocator(root));
  await ctx.games.scan();
  const tasks = new TaskReporter(ctx.events);
  instances = new InstanceManager(ctx.db, ctx.paths, ctx.games, ctx.events, silentLogger, tasks);
  server = await startServer();
  provider = new FakeProvider(server.url);
  const registry = new SourceRegistry();
  registry.register(provider);
  downloads = new DownloadManager(ctx.db, ctx.paths.downloads, ctx.events, silentLogger, 'test');
  mods = new ModService(ctx.db, ctx.paths, instances, ctx.games, new ModStore(ctx.paths.modStore), downloads, registry, ctx.settings, ctx.events, silentLogger, ctx.notifications, tasks);
  backups = new BackupService(ctx.db, ctx.paths, instances, mods, ctx.settings, ctx.events, silentLogger);
  ut = (await instances.create({ name: 'UT Modded', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null })).id;
  dr = (await instances.create({ name: 'DR Modded', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: null })).id;
});

afterEach(async () => {
  await server.close();
  ctx.close();
  tmp.cleanup();
});

const game = (id: string, rel: string) => join(instances.get(id).gamePath, ...rel.split('/'));
const read = (id: string, rel: string) => readFileSync(game(id, rel), 'utf8');

describe('Overlay mods', () => {
  it('installs, disables, re-enables and uninstalls - restoring the original exactly', async () => {
    const zip = writeZip(join(tmp.dir, 'music.zip'), [
      { name: 'Cool Music/mus_ruins.ogg', data: 'OggS NEW RUINS' },
      { name: 'Cool Music/readme.txt', data: 'enjoy' },
      { name: 'Cool Music/install.bat', data: 'del *.*' }
    ]);
    const plan = await mods.prepareFromFile(ut, zip, localMeta('Cool Music'));
    expect(plan.canInstall).toBe(true);
    expect(plan.needsUserInput).toBe(false);
    expect(plan.operations).toEqual([expect.objectContaining({ kind: 'overlay', targetPath: 'mus_ruins.ogg', replacesExisting: true })]);
    expect(plan.skipped.find((s) => s.entry.endsWith('install.bat'))!.severity).toBe('blocked');
    expect(plan.warnings.join(' ')).toMatch(/never runs/);

    const installed = await mods.confirm(plan.planId);
    expect(read(ut, 'mus_ruins.ogg')).toBe('OggS NEW RUINS');
    expect(existsSync(game(ut, 'install.bat'))).toBe(false);
    expect(installed.files[0].expectedInputSha256).not.toBeNull();
    // other instance and the original installation are untouched
    const original = ctx.games.getInstallation('undertale').path!;
    expect(readFileSync(join(original, 'mus_ruins.ogg'), 'utf8')).toBe('OggS original ruins');

    await mods.setEnabled(installed.id, false);
    expect(read(ut, 'mus_ruins.ogg')).toBe('OggS original ruins');
    await mods.setEnabled(installed.id, true);
    expect(read(ut, 'mus_ruins.ogg')).toBe('OggS NEW RUINS');
    await mods.uninstall(installed.id);
    expect(read(ut, 'mus_ruins.ogg')).toBe('OggS original ruins');
    expect(mods.installed({ instanceId: ut })).toHaveLength(0);
    expect(mods.historyList(ut).map((h) => h.action)).toEqual(['uninstall', 'enable', 'disable', 'install']);
  });

  it('asks which variant to install when a mod ships several versions of one file', async () => {
    const zip = writeZip(join(tmp.dir, 'variants.zip'), [
      { name: 'Option A/mus_ruins.ogg', data: 'A' },
      { name: 'Option B/mus_ruins.ogg', data: 'B' }
    ]);
    const plan = await mods.prepareFromFile(ut, zip, localMeta('Variants'));
    expect(plan.needsUserInput).toBe(true);
    const choice = plan.choices[0];
    expect(choice.options.map((o) => o.label)).toEqual(['Option A/mus_ruins.ogg', 'Option B/mus_ruins.ogg']);
    await mods.confirm(plan.planId, { [choice.id]: choice.options[1].id });
    expect(read(ut, 'mus_ruins.ogg')).toBe('B');
  });

  it('asks where an ambiguous Deltarune file goes and adds new files relative to the mod root', async () => {
    const zip = writeZip(join(tmp.dir, 'dr.zip'), [
      { name: 'Pack/data.win', data: Buffer.from(makeDataWin({ name: 'DELTARUNE', displayName: 'MODDED' })) },
      { name: 'Pack/chapter2_windows/lang/lang_ja.json', data: '{"modded":true}' },
      { name: 'Pack/chapter2_windows/new_track.ogg', data: 'OggS brand new' }
    ]);
    const plan = await mods.prepareFromFile(dr, zip, localMeta('DR Pack'));
    const q = plan.choices.find((c) => c.question.includes('data.win'))!;
    expect(q.options.map((o) => o.label)).toEqual(expect.arrayContaining(['data.win', 'chapter3_windows/data.win']));
    expect(plan.operations.find((o) => o.sourceEntry.endsWith('new_track.ogg'))).toMatchObject({ targetPath: 'chapter2_windows/new_track.ogg', replacesExisting: false });
    expect(plan.warnings.join(' ')).toMatch(/whole data\.win/);
    const ch3 = q.options.find((o) => o.label === 'chapter3_windows/data.win')!;
    await mods.confirm(plan.planId, { [q.id]: ch3.id });
    expect(readFileSync(game(dr, 'chapter3_windows/data.win')).includes(Buffer.from('MODDED'))).toBe(true);
    expect(readFileSync(game(dr, 'chapter2_windows/data.win')).includes(Buffer.from('MODDED'))).toBe(false);
    expect(read(dr, 'chapter2_windows/new_track.ogg')).toBe('OggS brand new');
    // uninstalling removes the added file again
    await mods.uninstall(mods.installed({ instanceId: dr })[0].id);
    expect(existsSync(game(dr, 'chapter2_windows/new_track.ogg'))).toBe(false);
  });

  it('follows an underune-mod.json manifest exactly', async () => {
    const manifest = { format: 1, name: 'Legend Remix', game: 'deltarune', files: [{ source: 'files/remix.ogg', target: 'mus/legend.ogg' }] };
    const zip = writeZip(join(tmp.dir, 'manifest.zip'), [
      { name: 'Legend Remix/underune-mod.json', data: JSON.stringify(manifest) },
      { name: 'Legend Remix/files/remix.ogg', data: 'OggS remix' }
    ]);
    const plan = await mods.prepareFromFile(dr, zip, localMeta('Legend Remix'));
    expect(plan.detectedFormat).toBe('Underune mod manifest');
    await mods.confirm(plan.planId);
    expect(read(dr, 'mus/legend.ogg')).toBe('OggS remix');
  });

  it('applies the load order and reports conflicts', async () => {
    const a = writeZip(join(tmp.dir, 'a.zip'), [{ name: 'mus_ruins.ogg', data: 'FROM A' }]);
    const b = writeZip(join(tmp.dir, 'b.zip'), [{ name: 'mus_ruins.ogg', data: 'FROM B' }]);
    const modA = await mods.confirm((await mods.prepareFromFile(ut, a, localMeta('A'))).planId);
    const planB = await mods.prepareFromFile(ut, b, localMeta('B'));
    expect(planB.conflicts).toEqual([{ modId: modA.id, modName: 'A', paths: ['mus_ruins.ogg'] }]);
    const modB = await mods.confirm(planB.planId);
    expect(read(ut, 'mus_ruins.ogg')).toBe('FROM B');
    expect(mods.conflicts(ut)[0]).toMatchObject({ severity: 'warning', message: expect.stringContaining('"B" wins') });
    await mods.reorder(ut, [modB.id, modA.id]);
    expect(read(ut, 'mus_ruins.ogg')).toBe('FROM A');
    await mods.setEnabled(modA.id, false);
    expect(read(ut, 'mus_ruins.ogg')).toBe('FROM B');
    await expect(mods.reorder(ut, [modA.id])).rejects.toThrow(/exactly once/);
  });
});

describe('xdelta patch mods', () => {
  it('finds the right chapter by checksum and patches only that file', async () => {
    const originalCh2 = readFileSync(game(dr, 'chapter2_windows/data.win'));
    const modded = Buffer.concat([originalCh2.subarray(0, 40), Buffer.from('PATCHED-BY-MOD'), originalCh2.subarray(40)]);
    const { patch } = await encodeVcdiff(originalCh2, modded);
    const zip = writeZip(join(tmp.dir, 'patch.zip'), [{ name: 'MyMod/mymod.xdelta', data: Buffer.from(patch) }, { name: 'MyMod/README.md', data: 'apply to chapter 2' }]);
    const plan = await mods.prepareFromFile(dr, zip, localMeta('Chapter 2 Patch'));
    expect(plan.errors).toEqual([]);
    expect(plan.operations).toEqual([expect.objectContaining({ kind: 'patch', targetPath: 'chapter2_windows/data.win' })]);
    await mods.confirm(plan.planId);
    expect(readFileSync(game(dr, 'chapter2_windows/data.win')).equals(modded)).toBe(true);
    expect(readFileSync(game(dr, 'chapter1_windows/data.win')).equals(readFileSync(join(ctx.games.getInstallation('deltarune').path!, 'chapter1_windows', 'data.win')))).toBe(true);
    // a bare .xdelta file works too (installed into Undertale it matches nothing)
    const bare = join(tmp.dir, 'bare.xdelta');
    writeFileSync(bare, patch);
    const wrong = await mods.prepareFromFile(ut, bare, localMeta('Wrong game'));
    expect(wrong.canInstall).toBe(false);
    expect(wrong.errors[0]).toMatch(/does not match any of your UNDERTALE files/);
  });

  it('rolls back completely when a patch no longer fits because another mod changed the file', async () => {
    const original = readFileSync(game(ut, 'data.win'));
    const { patch } = await encodeVcdiff(original, Buffer.concat([original, Buffer.from('extra')]));
    const patchZip = writeZip(join(tmp.dir, 'p.zip'), [{ name: 'p.xdelta', data: Buffer.from(patch) }]);
    // first install a mod that replaces data.win entirely
    const replacement = Buffer.from(makeDataWin({ name: 'UNDERTALE', displayName: 'Replaced' }));
    await mods.confirm((await mods.prepareFromFile(ut, writeZip(join(tmp.dir, 'r.zip'), [{ name: 'data.win', data: replacement }]), localMeta('Replacer'))).planId);
    const before = readFileSync(game(ut, 'data.win'));
    const plan = await mods.prepareFromFile(ut, patchZip, localMeta('Patch'));
    expect(plan.canInstall).toBe(true); // it matches the ORIGINAL data.win...
    await expect(mods.confirm(plan.planId)).rejects.toThrow(/previous files have been preserved/);
    expect(readFileSync(game(ut, 'data.win')).equals(before)).toBe(true); // ...but nothing changed
    expect(mods.installed({ instanceId: ut })).toHaveLength(1);
  });
});

describe('Safety rules', () => {
  it('never installs into Vanilla and never while the game runs', async () => {
    const zip = writeZip(join(tmp.dir, 'm.zip'), [{ name: 'mus_ruins.ogg', data: 'x' }]);
    await expect(mods.prepareFromFile('vanilla', zip, localMeta('x'))).rejects.toThrow(/Vanilla/);
    const probe = { findByImageName: async () => [], isSteamRunning: async () => true, killTree: async () => undefined };
    const spawnFn: SpawnFn = () => Object.assign(new EventEmitter(), { pid: 1 }) as unknown as ChildProcess;
    const launcher = new Launcher(ctx.db, ctx.games, instances, ctx.settings, ctx.events, silentLogger, ctx.notifications, new SaveSwap(join(tmp.dir, 'swap.json'), join(tmp.dir, 'lad'), silentLogger), probe, async () => undefined, spawnFn);
    await launcher.start({ gameId: 'undertale', instanceId: ut });
    const plan = await mods.prepareFromFile(ut, zip, localMeta('x'));
    await expect(mods.confirm(plan.planId)).rejects.toMatchObject({ code: 'INSTANCE_RUNNING' });
  });

  it('rejects unsafe and program-only downloads without changing anything', async () => {
    const evil = writeZip(join(tmp.dir, 'evil.zip'), [{ name: '../../../Windows/evil.dll', data: 'x' }]);
    await expect(mods.prepareFromFile(ut, evil, localMeta('evil'))).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE' });
    const programs = writeZip(join(tmp.dir, 'prog.zip'), [{ name: 'Setup.exe', data: 'MZ' }, { name: 'patcher.bat', data: 'x' }, { name: 'mod.csx', data: 'script' }]);
    const plan = await mods.prepareFromFile(ut, programs, localMeta('programs'));
    expect(plan.canInstall).toBe(false);
    expect(plan.errors[0]).toMatch(/only contains programs or scripts/);
    expect(plan.skipped.find((s) => s.entry === 'mod.csx')!.reason).toMatch(/UndertaleModTool/);
  });
});

describe('Restore points and recovery', () => {
  it('restores an earlier mod setup and the instance saves', async () => {
    const a = writeZip(join(tmp.dir, 'a.zip'), [{ name: 'mus_ruins.ogg', data: 'SETUP 1' }]);
    await mods.confirm((await mods.prepareFromFile(ut, a, localMeta('A'))).planId);
    writeFile(join(instances.get(ut).savesPath, 'UNDERTALE', 'file0'), 'save at point 1');
    const point = await backups.createRestorePoint(ut, 'Before experimenting');
    const b = writeZip(join(tmp.dir, 'b.zip'), [{ name: 'mus_menu0.ogg', data: 'SETUP 2' }]);
    await mods.confirm((await mods.prepareFromFile(ut, b, localMeta('B'))).planId);
    await mods.uninstall(mods.installed({ instanceId: ut }).find((m) => m.name === 'A')!.id);
    writeFile(join(instances.get(ut).savesPath, 'UNDERTALE', 'file0'), 'save later');

    await backups.restore(point.id);
    expect(mods.installed({ instanceId: ut }).map((m) => m.name)).toEqual(['A']);
    expect(read(ut, 'mus_ruins.ogg')).toBe('SETUP 1');
    expect(read(ut, 'mus_menu0.ogg')).toBe('OggS original menu');
    expect(readFileSync(join(instances.get(ut).savesPath, 'UNDERTALE', 'file0'), 'utf8')).toBe('save at point 1');
    const list = await backups.list(ut);
    expect(list[0]).toMatchObject({ kind: 'originals', label: 'Original game files' });

    await backups.restore(`originals:${ut}`);
    expect(read(ut, 'mus_ruins.ogg')).toBe('OggS original ruins');
    expect(mods.installed({ instanceId: ut }).every((m) => !m.enabled)).toBe(true);
  });

  it('repairs an instance after a crash in the middle of a change', async () => {
    const zip = writeZip(join(tmp.dir, 'm.zip'), [{ name: 'mus_ruins.ogg', data: 'MODDED' }]);
    await mods.confirm((await mods.prepareFromFile(ut, zip, localMeta('M'))).planId);
    // Simulate: Underune died after writing half-finished content and the journal.
    writeFileSync(game(ut, 'mus_ruins.ogg'), 'HALF WRITTEN GARBAGE');
    writeFileSync(join(instances.get(ut).gamePath, '..', 'txn.json'), JSON.stringify({ paths: ['mus_ruins.ogg'] }));
    await mods.recoverInterrupted();
    expect(read(ut, 'mus_ruins.ogg')).toBe('MODDED');
    expect(existsSync(join(instances.get(ut).gamePath, '..', 'txn.json'))).toBe(false);
  });
});

describe('Remote mods (one-click flow)', () => {
  it('downloads with checksum verification, installs, detects and applies an update', async () => {
    const v1 = writeZip(join(tmp.dir, 'srv-v1.zip'), [{ name: 'mus_ruins.ogg', data: 'REMOTE V1' }]);
    const v1buf = readFileSync(v1);
    server.files.set('/music-v1.zip', { data: v1buf });
    provider.files.set('1001', { name: 'music-v1.zip', md5: md5(v1buf), addedAt: '2026-11-01T00:00:00.000Z' });
    const plan = await mods.prepareRemote({ source: 'gamebanana', modId: '55', fileId: '1001', instanceId: ut, gameId: 'undertale' });
    expect(plan.needsUserInput).toBe(false);
    const installed = await mods.confirm(plan.planId);
    expect(read(ut, 'mus_ruins.ogg')).toBe('REMOTE V1');
    expect(installed).toMatchObject({ source: 'gamebanana', sourceModId: '55', sourceFileId: '1001', version: '1.0' });
    expect(downloads.list()[0]).toMatchObject({ state: 'completed', verified: true });

    // A newer file appears on the source.
    const v2 = readFileSync(writeZip(join(tmp.dir, 'srv-v2.zip'), [{ name: 'mus_ruins.ogg', data: 'REMOTE V2' }]));
    server.files.set('/music-v2.zip', { data: v2 });
    provider.files.set('1002', { name: 'music-v2.zip', md5: md5(v2), addedAt: '2099-01-01T00:00:00.000Z' });
    provider.version = '2.0';
    const updates = await mods.checkUpdates(ut);
    expect(updates[0]).toMatchObject({ hasUpdate: true, latestVersion: '2.0' });
    const updatePlan = await mods.prepareUpdate(installed.id);
    const updated = await mods.confirm(updatePlan.planId);
    expect(updated.id).toBe(installed.id);
    expect(updated.version).toBe('2.0');
    expect(read(ut, 'mus_ruins.ogg')).toBe('REMOTE V2');
    expect(mods.historyList(ut)[0].action).toBe('update');
  });

  it('refuses a remote file whose checksum does not match', async () => {
    server.files.set('/tampered.zip', { data: readFileSync(writeZip(join(tmp.dir, 't.zip'), [{ name: 'mus_ruins.ogg', data: 'EVIL' }])) });
    provider.files.set('2001', { name: 'tampered.zip', md5: '0'.repeat(32), addedAt: '2026-11-01T00:00:00.000Z' });
    await expect(mods.prepareRemote({ source: 'gamebanana', modId: '66', fileId: '2001', instanceId: ut, gameId: 'undertale' })).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' });
    expect(read(ut, 'mus_ruins.ogg')).toBe('OggS original ruins');
  });
});
/* Made by Crumbs + 21kid */
