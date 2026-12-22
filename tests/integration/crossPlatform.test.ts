/**
 * macOS / Linux support: game folder layouts, running the Windows build
 * through Proton / Wine, per-platform save folders, and the theme system
 * (new themes and the user's own Custom colours).
 * The launcher is given a simulated platform, so these run on any OS.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { createContext, fakeLocator, type TestContext } from '../helpers/context';
import { makeDataWin, makeDeltaruneInstall, makeSteamRoot, makeTempDir, writeFile } from '../helpers/fixtures';
import { InstanceManager } from '../../src/main/instances/instanceManager';
import { TaskReporter } from '../../src/main/core/tasks';
import { Launcher, type SpawnFn } from '../../src/main/launch/launcher';
import { SaveSwap } from '../../src/main/launch/saveSwap';
import type { ProcessProbe } from '../../src/main/launch/processes';
import { silentLogger } from '../../src/main/core/logger';
import { detectLayout } from '../../src/main/games/layout';
import { verifyInstallation } from '../../src/main/games/verifier';
import { findProtons, liveSaveDir } from '../../src/main/launch/compat';
import { GAMES, dataLocation } from '../../src/shared/games';
import { THEME_IDS, THEMES, sanitizeSettings } from '../../src/shared/settings';
import { customPalette, customLogoSvg, luminance } from '../../src/shared/themePalette';

const undertaleData = () => makeDataWin({ name: 'UNDERTALE', displayName: 'UNDERTALE', bytecode: 16, strings: ['1.08', 'version', ' (C) Toby Fox 2015-2017'] });

function makeMacUndertale(dir: string): string {
  const app = join(dir, 'UNDERTALE.app');
  writeFile(join(app, 'Contents', 'Info.plist'), '<plist><dict><key>CFBundleExecutable</key>\n<string>Mac_Runner</string></dict></plist>');
  writeFile(join(app, 'Contents', 'MacOS', 'Mac_Runner'), 'runner');
  writeFile(join(app, 'Contents', 'Resources', 'game.ios'), undertaleData());
  return dir;
}

function makeLinuxUndertale(dir: string): string {
  writeFile(join(dir, 'runner'), 'ELF runner');
  writeFile(join(dir, 'assets', 'game.unx'), undertaleData());
  return dir;
}

describe('Game folder layouts', () => {
  let tmp: ReturnType<typeof makeTempDir>;
  beforeEach(() => (tmp = makeTempDir()));
  afterEach(() => tmp.cleanup());

  it('recognises the macOS app bundle (program from Info.plist, data in Resources/game.ios)', async () => {
    const dir = makeMacUndertale(join(tmp.dir, 'Undertale'));
    const layout = await detectLayout(dir, GAMES.undertale, 'darwin');
    expect(layout).toMatchObject({ kind: 'mac', dataFile: 'game.ios', executable: join(dir, 'UNDERTALE.app', 'Contents', 'MacOS', 'Mac_Runner') });
    const result = await verifyInstallation(GAMES.undertale, dir, { manual: true });
    expect(result.status).toBe('installed');
    expect(result.version.displayVersion).toBe('1.08');
  });

  it('recognises the Linux build (runner + assets/game.unx)', async () => {
    const dir = makeLinuxUndertale(join(tmp.dir, 'Undertale'));
    const layout = await detectLayout(dir, GAMES.undertale, 'linux');
    expect(layout).toMatchObject({ kind: 'linux', dataDir: join(dir, 'assets'), dataFile: 'game.unx', executable: join(dir, 'runner') });
    expect((await verifyInstallation(GAMES.undertale, dir, { manual: true })).status).toBe('installed');
  });

  it('finds Deltarune chapters with any platform suffix and data file name', async () => {
    const dir = join(tmp.dir, 'DELTARUNE');
    const app = join(dir, 'DELTARUNE.app');
    writeFile(join(app, 'Contents', 'MacOS', 'Mac_Runner'), 'runner');
    writeFile(join(app, 'Contents', 'Resources', 'game.ios'), makeDataWin({ name: 'DELTARUNE', displayName: 'DELTARUNE', strings: ['The Beginning', "A Cyber's World"] }));
    for (const n of [1, 2]) writeFile(join(app, 'Contents', 'Resources', `chapter${n}_mac`, 'game.ios'), makeDataWin({ name: 'DELTARUNE', displayName: `DELTARUNE Chapter ${n}`, strings: ['1.52'] }));
    const result = await verifyInstallation(GAMES['deltarune-demo'], dir, { manual: true });
    expect(result.status).toBe('installed');
    expect(result.chapters.map((c) => [c.number, c.folder, c.available, c.title])).toEqual([
      [1, 'chapter1_mac', true, 'The Beginning'],
      [2, 'chapter2_mac', true, "A Cyber's World"]
    ]);
  });

  it('says clearly when no build of the game is in a folder', async () => {
    writeFile(join(tmp.dir, 'Empty', 'readme.txt'), 'hi');
    const result = await verifyInstallation(GAMES.undertale, join(tmp.dir, 'Empty'), { manual: true });
    expect(result.status).toBe('invalid-path');
    expect(result.problems[0]).toMatch(/UNDERTALE\.app or Linux runner/);
  });

  it('works out the data file from the program path (used by the Publish page)', () => {
    expect(dataLocation('C:\\Games\\Undertale', 'C:\\Games\\Undertale\\UNDERTALE.exe')).toEqual({ dir: 'C:\\Games\\Undertale', file: 'data.win', sep: '\\' });
    expect(dataLocation('/g/Undertale', '/g/Undertale/UNDERTALE.app/Contents/MacOS/Mac_Runner')).toEqual({ dir: '/g/Undertale/UNDERTALE.app/Contents/Resources', file: 'game.ios', sep: '/' });
    expect(dataLocation('/g/Undertale', '/g/Undertale/runner')).toEqual({ dir: '/g/Undertale/assets', file: 'game.unx', sep: '/' });
  });

  it('prefers the newest official Proton, then Experimental, then custom builds', () => {
    const root = join(tmp.dir, 'Steam');
    for (const name of ['Proton 8.0', 'Proton 9.0 (Beta)', 'Proton - Experimental']) writeFile(join(root, 'steamapps', 'common', name, 'proton'), '#!/usr/bin/env python3');
    writeFile(join(root, 'compatibilitytools.d', 'GE-Proton9-20', 'proton'), '#!/usr/bin/env python3');
    expect(findProtons(root, []).map((p) => p.label)).toEqual(['Proton 9.0 (Beta)', 'Proton 8.0', 'Proton - Experimental', 'GE-Proton9-20']);
  });

  it('knows where each build saves', () => {
    const base = { def: GAMES.undertale, env: {}, runner: null, compatData: null, home: '/home/frisk' };
    expect(liveSaveDir({ ...base, layout: 'mac', platform: 'darwin' })).toBe(join('/home/frisk', 'Library', 'Application Support', 'com.tobyfox.undertale'));
    expect(liveSaveDir({ ...base, layout: 'linux', platform: 'linux' })).toBe(join('/home/frisk', '.config', 'UNDERTALE'));
    expect(liveSaveDir({ ...base, layout: 'linux', platform: 'linux', env: { XDG_CONFIG_HOME: '/cfg' } })).toBe(join('/cfg', 'UNDERTALE'));
    expect(liveSaveDir({ ...base, def: GAMES.deltarune, layout: 'windows', platform: 'linux', runner: { kind: 'proton', program: 'p', label: 'Proton' }, compatData: '/lib/steamapps/compatdata/1671210' }))
      .toBe(join('/lib/steamapps/compatdata/1671210', 'pfx', 'drive_c', 'users', 'steamuser', 'AppData', 'Local', 'DELTARUNE'));
  });
});

// ------------------------------------------------------------------ launching

class FakeChild extends EventEmitter {
  constructor(public pid: number) {
    super();
  }
}

describe('Launching on Linux', () => {
  let tmp: ReturnType<typeof makeTempDir>;
  let ctx: TestContext;
  let instances: InstanceManager;
  let spawned: { cmd: string; args: readonly string[]; cwd: string; env: Record<string, string>; detached: boolean }[];
  let root: string;
  const probe: ProcessProbe = { findByImageName: async () => [], isSteamRunning: async () => true, killTree: async () => undefined };
  const fakeSpawn: SpawnFn = (cmd, args, options) => {
    spawned.push({ cmd, args, cwd: String(options.cwd), env: options.env as Record<string, string>, detached: !!options.detached });
    return new FakeChild(4242) as unknown as ChildProcess;
  };
  const launcher = (env: NodeJS.ProcessEnv = { PATH: '' }) =>
    new Launcher(ctx.db, ctx.games, instances, ctx.settings, ctx.events, silentLogger, ctx.notifications,
      new SaveSwap(join(ctx.paths.saveVault, 'swap.json'), join(tmp.dir, 'unused'), silentLogger), probe, async () => undefined, fakeSpawn, env, 'linux');

  async function setup(opts: { proton: boolean; nativeUndertale?: boolean }) {
    tmp = makeTempDir();
    root = join(tmp.dir, 'Steam');
    makeDeltaruneInstall(join(root, 'steamapps', 'common', 'DELTARUNE'), { chapters: [1, 2] });
    if (opts.nativeUndertale) makeLinuxUndertale(join(root, 'steamapps', 'common', 'Undertale'));
    if (opts.proton) writeFile(join(root, 'steamapps', 'common', 'Proton 9.0', 'proton'), '#!/usr/bin/env python3');
    const apps: Record<number, { installDir: string }> = { 1671210: { installDir: 'DELTARUNE' } };
    if (opts.nativeUndertale) apps[391540] = { installDir: 'Undertale' };
    makeSteamRoot(root, [{ path: root, apps }]);
    ctx = createContext(tmp.dir, fakeLocator(root));
    await ctx.games.scan();
    instances = new InstanceManager(ctx.db, ctx.paths, ctx.games, ctx.events, silentLogger, new TaskReporter(ctx.events));
    spawned = [];
  }
  afterEach(() => {
    ctx.close();
    tmp.cleanup();
  });

  it('runs the Windows build of Deltarune through Steam\'s Proton in the game\'s own prefix', async () => {
    await setup({ proton: true });
    await launcher().start({ gameId: 'deltarune', instanceId: 'vanilla', chapter: 2 });
    const s = spawned[0];
    const game = join(root, 'steamapps', 'common', 'DELTARUNE');
    expect(s.cmd).toBe(join(root, 'steamapps', 'common', 'Proton 9.0', 'proton'));
    expect(s.args).toEqual(['run', join(game, 'DELTARUNE.exe'), '-game', 'data.win', 'launcher']);
    expect(s.cwd).toBe(join(game, 'chapter2_windows'));
    expect(s.env.STEAM_COMPAT_DATA_PATH).toBe(join(root, 'steamapps', 'compatdata', '1671210'));
    expect(s.env.STEAM_COMPAT_CLIENT_INSTALL_PATH).toBe(root);
    expect(s.detached).toBe(true);
  });

  it('gives a Deltarune instance its own saves with the save swap inside the Proton prefix', async () => {
    await setup({ proton: true });
    const inst = await instances.create({ name: 'Mine', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 1 });
    const { plan, usesSwap } = await launcher().plan({ gameId: 'deltarune', instanceId: inst.id });
    expect(usesSwap).toBe(true);
    expect(plan.env.LOCALAPPDATA).toBeUndefined();
    expect(plan.liveSaveDir).toBe(join(root, 'steamapps', 'compatdata', '1671210', 'pfx', 'drive_c', 'users', 'steamuser', 'AppData', 'Local', 'DELTARUNE'));
  });

  it('falls back to Wine, and explains what to install when neither is there', async () => {
    await setup({ proton: false });
    await expect(launcher().start({ gameId: 'deltarune', instanceId: 'vanilla' })).rejects.toMatchObject({ code: 'MISSING_DEPENDENCY' });
    const bin = join(tmp.dir, 'bin');
    writeFile(join(bin, 'wine'), '#!/bin/sh');
    await launcher({ PATH: bin }).start({ gameId: 'deltarune', instanceId: 'vanilla' });
    expect(spawned[0].cmd).toBe(join(bin, 'wine'));
    expect(spawned[0].args[0]).toBe(join(root, 'steamapps', 'common', 'DELTARUNE', 'DELTARUNE.exe'));
  });

  it('runs Undertale\'s native Linux build directly', async () => {
    await setup({ proton: false, nativeUndertale: true });
    await launcher().start({ gameId: 'undertale', instanceId: 'vanilla' });
    const game = join(root, 'steamapps', 'common', 'Undertale');
    expect(spawned[0]).toMatchObject({ cmd: join(game, 'runner'), cwd: game });
    expect(spawned[0].args).toEqual([]);
  });
});

// ------------------------------------------------------------------ themes

describe('Themes', () => {
  it('has 13 themes (incl. White Purple, Caramel and Custom) that all survive saving', () => {
    expect(THEME_IDS).toHaveLength(13);
    for (const theme of THEME_IDS) {
      expect(THEMES[theme].label).toBeTruthy();
      expect(sanitizeSettings({ appearance: { theme } }).appearance.theme).toBe(theme);
    }
    expect(THEMES['white-purple'].tone).toBe('light');
    expect(THEMES.caramel.tone).toBe('light');
  });

  it('keeps valid custom colours and replaces broken ones with the defaults', () => {
    const ok = sanitizeSettings({ appearance: { theme: 'custom', customColors: { main: '#CF7724', side: '#FFEEC5' } } });
    expect(ok.appearance.customColors).toEqual({ main: '#CF7724', side: '#FFEEC5' });
    const bad = sanitizeSettings({ appearance: { customColors: { main: 'red', side: '#12345' } } });
    expect(bad.appearance.customColors).toEqual({ main: '#CF7724', side: '#FFEEC5' });
  });

  it('builds a whole palette from two colours: a light side colour gives a light theme', () => {
    const caramel = customPalette('#CF7724', '#FFEEC5');
    expect(caramel.tone).toBe('light');
    expect(caramel.tokens['--c-primary']).toBe('#cf7724');
    expect(caramel.tokens['--c-card-2']).toBe('#ffeec5');
    expect(luminance(caramel.tokens['--c-text'])).toBeLessThan(0.05); // dark, readable text on cream
    const night = customPalette('#22D3EE', '#0B1020');
    expect(night.tone).toBe('dark');
    expect(luminance(night.tokens['--c-text'])).toBeGreaterThan(0.7);
    // A pale main colour gets dark button text.
    expect(customPalette('#FDE68A', '#111111').onMain).not.toBe('#ffffff');
  });

  it('draws the Custom logo in the chosen colours and ignores anything that is not a hex colour', () => {
    const svg = customLogoSvg('#CF7724', '#FFEEC5');
    expect(svg.toLowerCase()).toContain('#cf7724');
    expect(svg.toLowerCase()).toContain('#ffeec5');
    expect(customLogoSvg('"><script>', 'x')).not.toContain('<script>');
  });
});
/* Made by Crumbs + 21kid */
