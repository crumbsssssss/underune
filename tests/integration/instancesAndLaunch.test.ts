import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { createContext, fakeLocator, type TestContext } from '../helpers/context';
import { makeDeltaruneInstall, makeSteamRoot, makeTempDir, makeUndertaleInstall, writeFile } from '../helpers/fixtures';
import { InstanceManager } from '../../src/main/instances/instanceManager';
import { TaskReporter } from '../../src/main/core/tasks';
import { Launcher, type SpawnFn } from '../../src/main/launch/launcher';
import { SaveSwap } from '../../src/main/launch/saveSwap';
import type { ProcessProbe } from '../../src/main/launch/processes';
import { silentLogger } from '../../src/main/core/logger';

class FakeChild extends EventEmitter {
  pid: number;
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
  exit(code: number) {
    this.emit('exit', code);
  }
}

let tmp: ReturnType<typeof makeTempDir>;
let ctx: TestContext;
let instances: InstanceManager;
let launcher: Launcher;
let swap: SaveSwap;
let localAppData: string;
let spawned: { cmd: string; args: readonly string[]; cwd: string; env: Record<string, string>; child: FakeChild }[];
let probe: ProcessProbe & { pids: Record<string, number[]>; steam: boolean; killed: number[] };
let opened: string[];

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
  ctx.games.statsProvider = (g) => instances.stats(g);
  localAppData = join(tmp.dir, 'LocalAppData');
  // The user's real Undertale saves (fake): must survive everything below.
  writeFile(join(localAppData, 'UNDERTALE', 'file0'), 'REAL SAVE: Frisk LV 19');
  writeFile(join(localAppData, 'UNDERTALE', 'undertale.ini'), '[General]\nName="Frisk"');
  swap = new SaveSwap(join(ctx.paths.saveVault, 'swap.json'), localAppData, silentLogger);
  spawned = [];
  probe = {
    pids: {},
    steam: true,
    killed: [],
    async findByImageName(name) {
      return this.pids[name] ?? [];
    },
    async isSteamRunning() {
      return this.steam;
    },
    async killTree(pid) {
      this.killed.push(pid);
      spawned.find((s) => s.child.pid === pid)?.child.exit(1);
    }
  };
  opened = [];
  let nextPid = 1000;
  const fakeSpawn: SpawnFn = (cmd, args, options) => {
    const child = new FakeChild(nextPid++);
    spawned.push({ cmd, args, cwd: String(options.cwd), env: options.env as Record<string, string>, child });
    return child as unknown as ChildProcess;
  };
  launcher = new Launcher(ctx.db, ctx.games, instances, ctx.settings, ctx.events, silentLogger, ctx.notifications, swap, probe,
    async (u) => void opened.push(u), fakeSpawn, { PATH: 'x', LOCALAPPDATA: localAppData });
});

afterEach(() => {
  ctx.close();
  tmp.cleanup();
});

const flush = () => new Promise((r) => setTimeout(r, 30));

describe('Instances', () => {
  it('creates an isolated copy, marks the first one default and adds steam_appid.txt for Undertale', async () => {
    const inst = await instances.create({ name: 'Modded', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null });
    expect(inst.status).toBe('ready');
    expect(inst.isDefault).toBe(true);
    expect(readFileSync(join(inst.gamePath, 'steam_appid.txt'), 'ascii')).toBe('391540');
    expect(existsSync(join(inst.gamePath, 'data.win'))).toBe(true);
    expect(inst.sizeBytes).toBeGreaterThan(0);
    expect(ctx.games.getState('undertale').instanceCount).toBe(1);
    expect(JSON.parse(readFileSync(join(inst.gamePath, '..', 'instance.json'), 'utf8')).name).toBe('Modded');
  });

  it('keeps instances independent of each other and of the original installation', async () => {
    const a = await instances.create({ name: 'A', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null });
    const b = await instances.create({ name: 'B', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null });
    writeFileSync(join(a.gamePath, 'mus_ruins.ogg'), 'MODDED MUSIC');
    expect(readFileSync(join(b.gamePath, 'mus_ruins.ogg'), 'utf8')).toBe('OggS original ruins');
    const original = ctx.games.getInstallation('undertale').path!;
    expect(readFileSync(join(original, 'mus_ruins.ogg'), 'utf8')).toBe('OggS original ruins');
    expect(existsSync(join(original, 'steam_appid.txt'))).toBe(false);
  });

  it('validates names and chapters', async () => {
    await instances.create({ name: 'Run', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 2 });
    await expect(instances.create({ name: 'run', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: null })).rejects.toThrow(/already/);
    await expect(instances.create({ name: 'Vanilla', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: null })).rejects.toThrow(/reserved/);
    await expect(instances.create({ name: 'X', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 9 })).rejects.toThrow(/not available/);
    await expect(instances.create({ name: 'Demo', gameId: 'deltarune-demo', saveMode: 'isolated', selectedChapter: null })).rejects.toThrow(/Demo is not installed/);
  });

  it('renames, changes default, duplicates and deletes', async () => {
    const a = await instances.create({ name: 'First', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 1 });
    const b = await instances.create({ name: 'Second', gameId: 'deltarune', saveMode: 'shared', selectedChapter: null });
    expect(instances.rename(b.id, 'Renamed').name).toBe('Renamed');
    expect(instances.setDefault(b.id).isDefault).toBe(true);
    expect(instances.get(a.id).isDefault).toBe(false);
    ctx.db.run(
      `INSERT INTO installed_mods (id, instance_id, game_id, source, source_mod_id, name, enabled, load_order, installed_at, updated_at, archive_name, archive_sha256, files_json, warnings_json)
       VALUES ('m1', ?, 'deltarune', 'local', 'x', 'Test Mod', 1, 0, 'now', 'now', 'x.zip', 'abc', '[]', '[]')`,
      a.id
    );
    writeFileSync(join(a.savesPath, 'marker.txt'), 'save data');
    const copy = await instances.duplicate(a.id, 'First (copy)');
    expect(copy.selectedChapter).toBe(1);
    expect(copy.modCount).toBe(1);
    expect(readFileSync(join(copy.savesPath, 'marker.txt'), 'utf8')).toBe('save data');
    await instances.delete(b.id);
    expect(instances.list().map((i) => i.name).sort()).toEqual(['First', 'First (copy)']);
    expect(instances.list().some((i) => i.isDefault)).toBe(true);
    expect(existsSync(b.gamePath)).toBe(false);
  });
});

describe('Launch plans (verified game behaviour)', () => {
  it('launches a Deltarune chapter exactly like the chapter select does', async () => {
    const r = await launcher.plan({ gameId: 'deltarune', instanceId: 'vanilla', chapter: 2 });
    expect(r.plan.args).toEqual(['-game', 'data.win', 'launcher']);
    expect(r.plan.cwd.endsWith('chapter2_windows')).toBe(true);
    expect(r.plan.env.LOCALAPPDATA).toBe(localAppData); // vanilla uses normal saves
  });

  it('opens the chapter select when no chapter is chosen', async () => {
    const r = await launcher.plan({ gameId: 'deltarune', instanceId: 'vanilla', chapter: null });
    expect(r.plan.args).toEqual([]);
    expect(r.plan.cwd.endsWith('DELTARUNE')).toBe(true);
  });

  it('refuses chapters the installed version does not have', async () => {
    await expect(launcher.plan({ gameId: 'deltarune', instanceId: 'vanilla', chapter: 7 })).rejects.toMatchObject({ code: 'CHAPTER_UNAVAILABLE' });
  });

  it('redirects Deltarune saves for instances with separate saves', async () => {
    const inst = await instances.create({ name: 'Iso', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 3 });
    const r = await launcher.plan({ gameId: 'deltarune', instanceId: inst.id });
    expect(r.chapter).toBe(3); // remembered per instance
    expect(r.plan.env.LOCALAPPDATA).toBe(inst.savesPath);
    expect(r.plan.executable.startsWith(inst.gamePath)).toBe(true);
    const shared = await instances.create({ name: 'Shared', gameId: 'deltarune', saveMode: 'shared', selectedChapter: null });
    expect((await launcher.plan({ gameId: 'deltarune', instanceId: shared.id })).plan.env.LOCALAPPDATA).toBe(localAppData);
  });

  it('refuses to launch games that are not installed', async () => {
    await expect(launcher.plan({ gameId: 'deltarune-demo', instanceId: 'vanilla' })).rejects.toMatchObject({ code: 'GAME_NOT_INSTALLED' });
  });
});

describe('Running games', () => {
  it('tracks processes, blocks double launches and records history', async () => {
    const run = await launcher.start({ gameId: 'deltarune', instanceId: 'vanilla', chapter: 1 });
    expect(run.state).toBe('running');
    await expect(launcher.start({ gameId: 'deltarune', instanceId: 'vanilla' })).rejects.toMatchObject({ code: 'ALREADY_RUNNING' });
    spawned[0].child.exit(0);
    await flush();
    expect(launcher.running()[0].state).toBe('exited');
    expect(launcher.recent(5)[0]).toMatchObject({ instanceName: 'Vanilla', chapter: 1, exitCode: 0 });
  });

  it('runs two Deltarune instances with separate saves at the same time', async () => {
    const a = await instances.create({ name: 'A', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 1 });
    const b = await instances.create({ name: 'B', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 2 });
    await launcher.start({ gameId: 'deltarune', instanceId: a.id });
    await launcher.start({ gameId: 'deltarune', instanceId: b.id });
    expect(launcher.running().filter((p) => p.state === 'running')).toHaveLength(2);
    expect(spawned[0].env.LOCALAPPDATA).not.toBe(spawned[1].env.LOCALAPPDATA);
    // Files of a running instance must not be modified.
    await expect(instances.withLock(a.id, 'install mods', async () => 1)).rejects.toMatchObject({ code: 'INSTANCE_RUNNING' });
    await launcher.stop(launcher.running()[0].runId);
    expect(probe.killed).toHaveLength(1);
  });

  it('needs Steam for Undertale instances and recreates a missing steam_appid.txt', async () => {
    const inst = await instances.create({ name: 'U', gameId: 'undertale', saveMode: 'shared', selectedChapter: null });
    probe.steam = false;
    await expect(launcher.start({ gameId: 'undertale', instanceId: inst.id })).rejects.toMatchObject({ code: 'STEAM_NOT_RUNNING' });
    probe.steam = true;
    writeFileSync(join(inst.gamePath, 'steam_appid.txt'), '391540');
    await launcher.start({ gameId: 'undertale', instanceId: inst.id });
    expect(spawned[0].cmd).toBe(join(inst.gamePath, 'UNDERTALE.exe'));
  });

  it('swaps Undertale saves in for the session and puts the real saves back afterwards', async () => {
    const inst = await instances.create({ name: 'Separate', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null });
    await launcher.start({ gameId: 'undertale', instanceId: inst.id });
    // During the session the game sees the (empty) instance save folder.
    expect(existsSync(join(localAppData, 'UNDERTALE', 'file0'))).toBe(false);
    expect(readFileSync(join(localAppData, 'UNDERTALE.underune-held', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
    // Vanilla Undertale must not start while saves are swapped.
    await expect(launcher.start({ gameId: 'undertale', instanceId: 'vanilla' })).rejects.toMatchObject({ code: 'SAVE_CONFLICT' });
    // The game writes a save, then exits.
    writeFile(join(localAppData, 'UNDERTALE', 'file0'), 'INSTANCE SAVE: Chara LV 1');
    spawned[0].child.exit(0);
    await flush();
    expect(readFileSync(join(localAppData, 'UNDERTALE', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
    expect(readFileSync(join(inst.savesPath, 'UNDERTALE', 'file0'), 'utf8')).toBe('INSTANCE SAVE: Chara LV 1');
    expect(existsSync(join(localAppData, 'UNDERTALE.underune-held'))).toBe(false);
    expect(swap.current()).toBeNull();
  });

  it('refuses a separate-saves Undertale session while another Undertale is running', async () => {
    const inst = await instances.create({ name: 'Separate', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null });
    probe.pids['UNDERTALE.exe'] = [4242];
    await expect(launcher.start({ gameId: 'undertale', instanceId: inst.id })).rejects.toMatchObject({ code: 'SAVE_CONFLICT' });
    expect(readFileSync(join(localAppData, 'UNDERTALE', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
  });

  it('starts vanilla through Steam when asked', async () => {
    await launcher.start({ gameId: 'deltarune', instanceId: 'vanilla', viaSteam: true });
    expect(opened).toEqual(['steam://rungameid/1671210']);
    expect(spawned).toHaveLength(0);
  });
});

describe('Save swap crash recovery', () => {
  const instanceSaves = () => join(tmp.dir, 'inst-saves');
  const params = () => ({ gameId: 'undertale' as const, saveFolderName: 'UNDERTALE', instanceId: 'i1', instanceName: 'Test', instanceSavesDir: instanceSaves() });

  it('restores after a crash during an active session', async () => {
    await swap.activate(params());
    writeFile(join(localAppData, 'UNDERTALE', 'file0'), 'progress made in instance');
    // simulate Underune crashing: a brand-new SaveSwap reads the journal
    const recovered = new SaveSwap(join(ctx.paths.saveVault, 'swap.json'), localAppData, silentLogger);
    expect(await recovered.restore()).toBe('restored');
    expect(readFileSync(join(localAppData, 'UNDERTALE', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
    expect(readFileSync(join(instanceSaves(), 'UNDERTALE', 'file0'), 'utf8')).toBe('progress made in instance');
  });

  it('restores after a crash in the middle of setting up', async () => {
    await swap.activate(params());
    const journalPath = join(ctx.paths.saveVault, 'swap.json');
    const j = JSON.parse(readFileSync(journalPath, 'utf8'));
    j.state = 'activating';
    writeFileSync(journalPath, JSON.stringify(j));
    expect(await swap.restore()).toBe('restored');
    expect(readFileSync(join(localAppData, 'UNDERTALE', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
    expect(existsSync(join(instanceSaves(), 'UNDERTALE'))).toBe(false); // nothing was played, nothing copied
  });

  it('finishes a restore that crashed after the live folder was removed', async () => {
    await swap.activate(params());
    writeFile(join(localAppData, 'UNDERTALE', 'file0'), 'instance progress');
    const journalPath = join(ctx.paths.saveVault, 'swap.json');
    // Do steps 1-2 by hand, then "crash" before step 3.
    const { copyTree, removeTree, renameWithRetry } = await import('../../src/main/core/fsx');
    await copyTree(join(localAppData, 'UNDERTALE'), join(instanceSaves(), 'UNDERTALE.incoming'));
    await removeTree(join(localAppData, 'UNDERTALE'));
    const j = JSON.parse(readFileSync(journalPath, 'utf8'));
    j.state = 'restoring';
    writeFileSync(journalPath, JSON.stringify(j));
    expect(await swap.restore()).toBe('restored');
    expect(readFileSync(join(localAppData, 'UNDERTALE', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
    expect(readFileSync(join(instanceSaves(), 'UNDERTALE', 'file0'), 'utf8')).toBe('instance progress');
    void renameWithRetry;
  });

  it('never activates on top of an unexplained set-aside folder', async () => {
    writeFile(join(localAppData, 'UNDERTALE.underune-held', 'file0'), 'old');
    await expect(swap.activate(params())).rejects.toMatchObject({ code: 'SAVE_CONFLICT' });
  });

  it('recovers at start-up only after the game has closed', async () => {
    await swap.activate(params());
    probe.pids['UNDERTALE.exe'] = [77];
    await launcher.recoverSaveSwap();
    expect(swap.current()).not.toBeNull();
    probe.pids['UNDERTALE.exe'] = [];
    await launcher.recoverSaveSwap();
    expect(swap.current()).toBeNull();
    expect(readFileSync(join(localAppData, 'UNDERTALE', 'file0'), 'utf8')).toBe('REAL SAVE: Frisk LV 19');
  });
});
/* Made by Crumbs + 21kid */
