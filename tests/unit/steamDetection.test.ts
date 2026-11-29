import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { findSteamRoots } from '../../src/main/steam/steamLocator';
import { scanSteamLibraries } from '../../src/main/steam/libraryScanner';
import { findSteamArtwork } from '../../src/main/steam/artwork';
import { makeSteamArtwork, makeSteamRoot, makeTempDir, writeFile } from '../helpers/fixtures';

let tmp: ReturnType<typeof makeTempDir>;
beforeEach(() => (tmp = makeTempDir()));
afterEach(() => tmp.cleanup());

describe('Steam root discovery', () => {
  it('uses the registry value, not a hardcoded folder', async () => {
    const custom = join(tmp.dir, 'Custom Steam Location', 'Steam2');
    makeSteamRoot(custom, [{ path: custom, apps: {} }]);
    const roots = await findSteamRoots({
      platform: 'win32',
      home: tmp.dir,
      overrideRoot: null,
      regQuery: async (key, name) => (key === 'HKCU\\Software\\Valve\\Steam' && name === 'SteamPath' ? custom.replace(/\\/g, '/') : null),
      exists: existsSync
    });
    expect(roots[0].path.toLowerCase()).toBe(custom.toLowerCase());
    expect(roots[0].source).toContain('registry');
  });

  it('ignores registry values that point at folders without Steam data', async () => {
    const roots = await findSteamRoots({
      platform: 'win32',
      home: tmp.dir,
      overrideRoot: null,
      regQuery: async () => join(tmp.dir, 'uninstalled-steam'),
      exists: (p) => existsSync(p) && p.startsWith(tmp.dir)
    });
    expect(roots).toEqual([]);
  });

  it('deduplicates the same folder reported by several registry keys', async () => {
    const root = join(tmp.dir, 'Steam');
    makeSteamRoot(root, [{ path: root, apps: {} }]);
    const roots = await findSteamRoots({
      platform: 'win32',
      home: tmp.dir,
      overrideRoot: null,
      regQuery: async () => root,
      exists: (p) => existsSync(p) && p.startsWith(tmp.dir)
    });
    expect(roots).toHaveLength(1);
  });

  it('ignores a leftover parent folder that only has an empty steamapps (real-world layout)', async () => {
    // Reproduces the developer machine: Steam\steamapps\common (leftover) + Steam\Steam2 (real client)
    const parent = join(tmp.dir, 'Steam');
    const real = join(parent, 'Steam2');
    writeFile(join(parent, 'steamapps', 'common', '.keep'), '');
    makeSteamRoot(real, [{ path: real, apps: {} }]);
    const roots = await findSteamRoots({
      platform: 'win32',
      home: tmp.dir,
      overrideRoot: null,
      regQuery: async () => real.replace(/\\/g, '/'),
      exists: (p) => p.startsWith(tmp.dir) && existsSync(p)
    });
    expect(roots.map((r) => r.path.toLowerCase())).toEqual([real.toLowerCase()]);
  });

  it('finds Linux Flatpak installs from the home folder', async () => {
    const flatpak = join(tmp.dir, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam');
    makeSteamRoot(flatpak, [{ path: flatpak, apps: {} }]);
    const roots = await findSteamRoots({ platform: 'linux', home: tmp.dir, overrideRoot: null, regQuery: async () => null, exists: existsSync });
    expect(roots.map((r) => r.source)).toContain('Flatpak');
  });
});

describe('Steam library scanning', () => {
  it('finds games across several libraries on different "drives"', async () => {
    const root = join(tmp.dir, 'C', 'Steam');
    const driveD = join(tmp.dir, 'D', 'SteamLibrary');
    const driveE = join(tmp.dir, 'E', 'Games', 'Steam');
    makeSteamRoot(root, [
      { path: root, apps: {} },
      { path: driveD, label: 'Fast SSD', apps: { 391540: { installDir: 'Undertale', buildId: '4279148' } } },
      { path: driveE, apps: { 1671210: { installDir: 'DELTARUNE', buildId: '24484059' } } }
    ]);
    const r = await scanSteamLibraries(root, [391540, 1671210, 1690940]);
    expect(r.libraries).toHaveLength(3);
    expect(r.manifests.get(391540)!.gamePath).toBe(join(driveD, 'steamapps', 'common', 'Undertale'));
    expect(r.manifests.get(1671210)!.buildId).toBe('24484059');
    expect(r.manifests.has(1690940)).toBe(false);
    expect(r.libraries.find((l) => l.path === driveD)!.label).toBe('Fast SSD');
  });

  it('supports the legacy libraryfolders.vdf format', async () => {
    const root = join(tmp.dir, 'Steam');
    const lib = join(tmp.dir, 'OtherDrive', 'Lib');
    makeSteamRoot(root, [{ path: root, apps: {} }, { path: lib, apps: { 391540: { installDir: 'Undertale' } } }], 'old');
    const r = await scanSteamLibraries(root, [391540]);
    expect(r.manifests.get(391540)?.libraryPath).toBe(lib);
  });

  it('reports a game listed in a library whose manifest is missing', async () => {
    const root = join(tmp.dir, 'Steam');
    makeSteamRoot(root, [{ path: root, apps: { 1671210: { installDir: 'DELTARUNE', listedOnly: true } } }]);
    const r = await scanSteamLibraries(root, [1671210]);
    expect(r.manifests.has(1671210)).toBe(false);
    expect(r.listedWithoutManifest.get(1671210)).toBe(root);
  });

  it('survives a corrupted manifest and a corrupted library list', async () => {
    const root = join(tmp.dir, 'Steam');
    makeSteamRoot(root, [{ path: root, apps: { 391540: { installDir: 'Undertale', damaged: true } } }]);
    writeFile(join(root, 'config', 'libraryfolders.vdf'), '"libraryfolders" { "0" { "path" ');
    const r = await scanSteamLibraries(root, [391540]);
    expect(r.manifests.has(391540)).toBe(false);
    expect(r.warnings.join(' ')).toMatch(/damaged/);
    expect(r.warnings.join(' ')).toMatch(/could not be read/);
  });

  it('warns about libraries on disconnected drives', async () => {
    const root = join(tmp.dir, 'Steam');
    makeSteamRoot(root, [{ path: root, apps: {} }]);
    writeFile(
      join(root, 'steamapps', 'libraryfolders.vdf'),
      `"libraryfolders" { "0" { "path" "${root.replace(/\\/g, '\\\\')}" } "1" { "path" "${join(tmp.dir, 'Z-unplugged').replace(/\\/g, '\\\\')}" "apps" { "391540" "1" } } }`
    );
    const r = await scanSteamLibraries(root, [391540]);
    expect(r.warnings.join(' ')).toMatch(/not reachable/);
  });

  it('works when Steam has no libraryfolders.vdf at all', async () => {
    const root = join(tmp.dir, 'Steam');
    writeFile(join(root, 'steamapps', 'appmanifest_391540.acf'), '"AppState" { "appid" "391540" "installdir" "Undertale" "StateFlags" "4" }');
    const r = await scanSteamLibraries(root, [391540]);
    expect(r.manifests.get(391540)?.installDir).toBe('Undertale');
    expect(r.warnings.join(' ')).toMatch(/No readable libraryfolders/);
  });
});

describe('Steam artwork cache', () => {
  it('finds hero and logo images in the per-app cache folder', () => {
    const root = join(tmp.dir, 'Steam');
    makeSteamArtwork(root, 391540);
    const art = findSteamArtwork(root, 391540);
    expect(art.hero).toMatch(/library_hero\.jpg$/);
    expect(art.logo).toMatch(/logo\.png$/);
    expect(art.portrait).toBeNull();
    expect(findSteamArtwork(root, 1690940)).toEqual({ hero: null, logo: null, portrait: null });
  });
});
/* Made by Crumbs + 21kid */
