import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { renameSync, writeFileSync } from 'node:fs';
import { createContext, fakeLocator, type TestContext } from '../helpers/context';
import { makeDeltaruneInstall, makeSteamArtwork, makeSteamRoot, makeTempDir, makeUndertaleInstall } from '../helpers/fixtures';
import { Database } from '../../src/main/db/database';
import { silentLogger } from '../../src/main/core/logger';

let tmp: ReturnType<typeof makeTempDir>;
let ctx: TestContext | null = null;
beforeEach(() => (tmp = makeTempDir()));
afterEach(() => {
  ctx?.close();
  ctx = null;
  tmp.cleanup();
});

function setupSteam(opts: { undertale?: boolean; deltarune?: boolean; demo?: boolean } = {}) {
  const root = join(tmp.dir, 'Steam');
  const lib2 = join(tmp.dir, 'D-drive', 'SteamLibrary');
  const apps1: Record<number, { installDir: string; buildId?: string }> = {};
  const apps2: Record<number, { installDir: string; buildId?: string }> = {};
  if (opts.undertale) {
    apps1[391540] = { installDir: 'Undertale', buildId: '4279148' };
    makeUndertaleInstall(join(root, 'steamapps', 'common', 'Undertale'));
  }
  if (opts.deltarune) {
    apps2[1671210] = { installDir: 'DELTARUNE', buildId: '24484059' };
    makeDeltaruneInstall(join(lib2, 'steamapps', 'common', 'DELTARUNE'));
  }
  if (opts.demo) {
    apps2[1690940] = { installDir: 'DELTARUNEdemo' };
    makeDeltaruneInstall(join(lib2, 'steamapps', 'common', 'DELTARUNEdemo'), { chapters: [1, 2] });
  }
  makeSteamRoot(root, [{ path: root, apps: apps1 }, { path: lib2, apps: apps2 }]);
  return { root, lib2 };
}

describe('GameService', () => {
  it('detects both games across libraries and keeps the demo separate', async () => {
    const { root, lib2 } = setupSteam({ undertale: true, deltarune: true });
    makeSteamArtwork(root, 391540);
    ctx = createContext(tmp.dir, fakeLocator(root));
    const report = await ctx.games.scan();
    expect(report.libraries).toHaveLength(2);
    const [ut, dr, demo] = ctx.games.list();
    expect(ut.installation.status).toBe('installed');
    expect(ut.installation.version.steamBuildId).toBe('4279148');
    expect(ut.installation.version.displayVersion).toBe('1.08');
    expect(ut.artwork.origin).toBe('steam-cache');
    expect(ut.locked).toBe(false);
    expect(dr.installation.path).toBe(join(lib2, 'steamapps', 'common', 'DELTARUNE'));
    expect(dr.installation.chapters).toHaveLength(5);
    expect(demo.installation.status).toBe('not-installed');
    expect(demo.locked).toBe(true);
    expect(ctx.emitted.some((e) => e.event === 'games.changed')).toBe(true);
  });

  it('locks games when nothing is installed and Steam is missing', async () => {
    ctx = createContext(tmp.dir, fakeLocator(null));
    const report = await ctx.games.scan();
    expect(report.steamRoot).toBeNull();
    expect(report.warnings[0]).toMatch(/Steam was not found/);
    expect(ctx.games.list().every((g) => g.locked)).toBe(true);
    expect(() => ctx!.games.requireInstalled('undertale')).toThrow(/Undertale installation not detected/);
  });

  it('detects the demo alone, then unlocks the full game after it is installed', async () => {
    const { root, lib2 } = setupSteam({ demo: true });
    ctx = createContext(tmp.dir, fakeLocator(root));
    await ctx.games.scan();
    let states = ctx.games.list();
    expect(states[1].installation.status).toBe('not-installed');
    expect(states[2].installation.status).toBe('installed');
    expect(states[2].installation.chapters.map((c) => c.number)).toEqual([1, 2]);

    // The user buys and installs the full game, then presses "Rescan Steam".
    makeDeltaruneInstall(join(lib2, 'steamapps', 'common', 'DELTARUNE'));
    makeSteamRoot(root, [{ path: root, apps: {} }, { path: lib2, apps: { 1671210: { installDir: 'DELTARUNE' }, 1690940: { installDir: 'DELTARUNEdemo' } } }]);
    await ctx.games.scan();
    states = ctx.games.list();
    expect(states[1].installation.status).toBe('installed');
    expect(states[2].installation.status).toBe('installed');
    expect(states[1].installation.path).not.toBe(states[2].installation.path);
    expect(ctx.notifications.list().some((n) => /full Deltarune experience is now unlocked/.test(n.message))).toBe(true);
  });

  it('prefers a manual location, validates it and remembers it', async () => {
    const { root } = setupSteam({ undertale: true });
    const manual = makeUndertaleInstall(join(tmp.dir, 'Portable', 'Undertale'));
    ctx = createContext(tmp.dir, fakeLocator(root));
    await ctx.games.scan();
    await expect(ctx.games.setManualPath('undertale', join(tmp.dir, 'empty'))).rejects.toThrow(/does not exist/);
    const state = await ctx.games.setManualPath('undertale', manual);
    expect(state.installation.source).toBe('manual');
    expect(state.installation.path).toBe(manual);
    await ctx.games.scan();
    expect(ctx.games.getInstallation('undertale').path).toBe(manual);
    const cleared = await ctx.games.clearManualPath('undertale');
    expect(cleared.installation.source).toBe('steam');
  });

  it('reports a moved installation and a broken one on rescan', async () => {
    const { root } = setupSteam({ undertale: true });
    ctx = createContext(tmp.dir, fakeLocator(root));
    await ctx.games.scan();
    // Steam moved the game to another library folder.
    const newLib = join(tmp.dir, 'E-drive', 'Lib');
    renameSync(join(root, 'steamapps', 'common', 'Undertale'), join(tmp.dir, 'moved-undertale'));
    makeSteamRoot(root, [{ path: root, apps: {} }, { path: newLib, apps: { 391540: { installDir: 'Undertale' } } }]);
    renameSync(join(tmp.dir, 'moved-undertale'), join(newLib, 'steamapps', 'common', 'Undertale'));
    const report = await ctx.games.scan();
    expect(report.found.find((f) => f.gameId === 'undertale')!.message).toMatch(/moved from/);

    // Then data.win gets damaged.
    writeFileSync(join(newLib, 'steamapps', 'common', 'Undertale', 'data.win'), 'garbage');
    await ctx.games.scan();
    expect(ctx.games.getInstallation('undertale').status).toBe('files-missing');
    expect(ctx.notifications.list()[0].title).toMatch(/no longer available/);
  });

  it('flags Steam installs that are not fully installed', async () => {
    const root = join(tmp.dir, 'Steam');
    makeUndertaleInstall(join(root, 'steamapps', 'common', 'Undertale'));
    makeSteamRoot(root, [{ path: root, apps: { 391540: { installDir: 'Undertale', stateFlags: 1026 } } }]);
    ctx = createContext(tmp.dir, fakeLocator(root));
    await ctx.games.scan();
    const i = ctx.games.getInstallation('undertale');
    expect(i.status).toBe('needs-verification');
    expect(i.problems[0]).toMatch(/not fully installed/);
  });

  it('persists detection results and settings across restarts', async () => {
    const { root } = setupSteam({ undertale: true, deltarune: true });
    ctx = createContext(tmp.dir, fakeLocator(root));
    await ctx.games.scan();
    ctx.games.setVanillaChapter('deltarune', 3);
    ctx.settings.update({ appearance: { theme: 'white' }, downloads: { maxConcurrent: 4 } });
    expect(() => ctx!.games.setVanillaChapter('deltarune', 9)).toThrow(/not available/);
    ctx.close();

    ctx = createContext(tmp.dir, fakeLocator(root)); // "restart" on the same data folder
    const dr = ctx.games.getState('deltarune');
    expect(dr.installation.status).toBe('installed');
    expect(dr.vanillaChapter).toBe(3);
    expect(ctx.settings.get().appearance.theme).toBe('white');
    expect(ctx.settings.get().downloads.maxConcurrent).toBe(4);
    expect(ctx.games.lastScan()?.steamRoot).toBe(root);
  });
});

describe('Database safety', () => {
  it('recovers from a corrupted database file without crashing', () => {
    const file = join(tmp.dir, 'broken.db');
    writeFileSync(file, 'this is definitely not sqlite'.repeat(200));
    const db = new Database(file, silentLogger);
    expect(db.recoveredFromCorruption).toMatch(/broken\.db\.corrupt-/);
    expect(db.schemaVersion).toBeGreaterThan(0);
    db.close();
  });

  it('repairs invalid stored settings field by field', () => {
    ctx = createContext(tmp.dir, fakeLocator(null));
    ctx.db.run(
      "INSERT INTO settings (key, value, updated_at) VALUES ('app', ?, 'x') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      JSON.stringify({ appearance: { theme: 'neon', accent: 'not-a-color' }, downloads: { maxConcurrent: 99 }, general: { profileName: 'Kris' } })
    );
    ctx.close();
    ctx = createContext(tmp.dir, fakeLocator(null));
    const s = ctx.settings.get();
    expect(s.appearance.theme).toBe('purple');
    expect(s.appearance.accent).toBeNull();
    expect(s.downloads.maxConcurrent).toBe(2);
    expect(s.general.profileName).toBe('Kris');
  });

  it('keeps all five themes and moves old default accents to "theme colour" once', () => {
    const store = (value: unknown) => {
      ctx?.close();
      ctx = createContext(tmp.dir, fakeLocator(null));
      ctx.db.run(
        "INSERT INTO settings (key, value, updated_at) VALUES ('app', ?, 'x') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        JSON.stringify(value)
      );
      ctx.close();
      ctx = createContext(tmp.dir, fakeLocator(null));
      return ctx.settings.get();
    };
    // saved by the purple-only launcher: the old default accent becomes "theme colour"
    expect(store({ appearance: { theme: 'purple', accent: '#8b5cf6' }, general: { profileColor: '#7C3AED' } })).toMatchObject({
      appearance: { theme: 'purple', accent: null },
      general: { profileColor: '#7C3AED' }
    });
    // saved by the cherry-blossom-only launcher
    expect(store({ appearance: { theme: 'blossom', accent: '#EC4899', paletteVersion: 2 } }).appearance).toMatchObject({ theme: 'blossom', accent: null });
    for (const theme of ['purple', 'blossom', 'dark', 'white', 'crimson'] as const) {
      ctx!.settings.update({ appearance: { theme } });
      expect(ctx!.settings.get().appearance.theme).toBe(theme);
    }
    // a colour picked on purpose is kept, even one that used to be a default
    ctx!.settings.update({ appearance: { theme: 'crimson', accent: '#8B5CF6' } });
    ctx!.close();
    ctx = createContext(tmp.dir, fakeLocator(null));
    expect(ctx.settings.get().appearance).toMatchObject({ theme: 'crimson', accent: '#8B5CF6', paletteVersion: 3 });
    ctx.settings.update({ appearance: { accent: null } });
    expect(ctx.settings.get().appearance.accent).toBeNull();
  });
});
/* Made by Crumbs + 21kid */
