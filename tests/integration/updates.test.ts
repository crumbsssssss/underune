import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContext, fakeLocator, type TestContext } from '../helpers/context';
import { makeTempDir } from '../helpers/fixtures';
import { silentLogger } from '../../src/main/core/logger';
import { HttpClient } from '../../src/main/sources/http';
import { compareVersions, plainNotes, updateManifestName, UpdateService, type UpdateEngine } from '../../src/main/updates/updateService';

const releasesJson = [
  { tag_name: 'v0.1.2', name: 'Underune 0.1.2', body: '<p>Auto-updates</p>', draft: false, prerelease: false, published_at: '2026-12-22T10:00:00Z', html_url: 'https://github.com/x/r/v0.1.2', assets: [{ name: 'latest.yml' }] },
  { tag_name: 'v0.1.3-beta', name: 'beta', body: '', draft: false, prerelease: true, published_at: null, html_url: '', assets: [{ name: 'latest.yml' }] },
  { tag_name: 'v0.1.1', name: null, body: 'Themes', draft: false, prerelease: false, published_at: '2026-11-30T10:00:00Z', html_url: 'https://github.com/x/r/v0.1.1', assets: [{ name: 'latest.yml' }] },
  { tag_name: 'v0.1.0', name: 'Underune 0.1.0', body: 'First', draft: false, prerelease: false, published_at: '2026-11-29T10:00:00Z', html_url: 'https://github.com/x/r/v0.1.0', assets: [{ name: 'Underune-Setup-0.1.0.exe' }] },
  { tag_name: 'v0.0.9', name: 'draft', body: '', draft: true, prerelease: false, published_at: null, html_url: '', assets: [] }
];

const fakeFetch = (async () => new Response(JSON.stringify(releasesJson), { status: 200 })) as unknown as typeof fetch;

class FakeEngine implements UpdateEngine {
  canInstall = true;
  note = null;
  latest: string | null = '0.1.2';
  checks: (string | null)[] = [];
  downloads = 0;
  installs = 0;
  async check(target: string | null) {
    this.checks.push(target);
    const v = target ?? this.latest;
    return v ? { version: v, notes: `notes ${v}` } : null;
  }
  async download(onProgress: (p: number) => void) {
    this.downloads++;
    onProgress(50);
    onProgress(100);
  }
  install() {
    this.installs++;
  }
}

let tmp: ReturnType<typeof makeTempDir>;
let ctx: TestContext;
let engine: FakeEngine;
let svc: UpdateService;

beforeEach(() => {
  tmp = makeTempDir();
  ctx = createContext(tmp.dir, fakeLocator(null));
  engine = new FakeEngine();
  svc = new UpdateService('0.1.1', ctx.settings, new HttpClient('test', silentLogger, fakeFetch), ctx.events, ctx.notifications, silentLogger, 'win32');
});
afterEach(() => {
  svc.stop();
  ctx.close();
  tmp.cleanup();
});

describe('version helpers', () => {
  it('compares versions numerically', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBe(1);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.1.0', '0.2.0')).toBe(-1);
  });
  it('turns release notes into plain text', () => {
    expect(plainNotes('<h2>New</h2><ul><li>Updates</li><li>A &amp; B</li></ul>')).toBe('New\n- Updates\n- A & B');
    expect(plainNotes(null)).toBeNull();
  });
  it('knows the manifest per platform', () => {
    expect(updateManifestName('win32')).toBe('latest.yml');
    expect(updateManifestName('linux')).toBe('latest-linux.yml');
  });
});

describe('UpdateService', () => {
  it('finds, downloads and installs a newer version when automatic updates are on', async () => {
    svc.attach(engine);
    await svc.check(true);
    await new Promise((r) => setTimeout(r, 10));
    const st = svc.status();
    expect(st.version).toBe('0.1.2');
    expect(st.state).toBe('downloaded');
    expect(engine.downloads).toBe(1);
    expect(ctx.notifications.list().some((n) => n.title.includes('0.1.2 is ready'))).toBe(true);
    svc.install();
    expect(engine.installs).toBe(1);
    expect(svc.status().state).toBe('installing');
    expect(ctx.emitted.some((e) => e.event === 'updates.changed')).toBe(true);
  });

  it('only reports the update when automatic updates are off', async () => {
    ctx.settings.update({ general: { autoUpdate: false } });
    svc.attach(engine);
    const st = await svc.check(true);
    expect(st.state).toBe('available');
    expect(engine.downloads).toBe(0);
    await svc.download();
    expect(svc.status().state).toBe('downloaded');
  });

  it('says so when Underune is up to date', async () => {
    engine.latest = null;
    svc.attach(engine);
    expect((await svc.check(true)).state).toBe('not-available');
  });

  it('lists published versions newest first, without drafts and pre-releases', async () => {
    svc.attach(engine);
    const list = await svc.releases();
    expect(list.map((r) => r.version)).toEqual(['0.1.2', '0.1.1', '0.1.0']);
    expect(list[0].newer).toBe(true);
    expect(list[1].current).toBe(true);
    expect(list[1].name).toBe('Underune 0.1.1');
    // 0.1.0 has no latest.yml, so it can't be installed from inside the app.
    expect(list[2].installable).toBe(false);
  });

  it('downgrades: turns automatic updates off, downloads the chosen version and installs it', async () => {
    svc = new UpdateService('0.1.2', ctx.settings, new HttpClient('test', silentLogger, fakeFetch), ctx.events, ctx.notifications, silentLogger, 'win32');
    svc.attach(engine);
    await svc.installVersion('0.1.1');
    expect(engine.checks).toContain('0.1.1');
    expect(engine.downloads).toBe(1);
    expect(engine.installs).toBe(1);
    expect(svc.status().downgrade).toBe(true);
    expect(ctx.settings.get().general.autoUpdate).toBe(false);
  });

  it('refuses versions that are unknown, installed or not installable', async () => {
    svc.attach(engine);
    await expect(svc.installVersion('9.9.9')).rejects.toThrow(/not found/);
    await expect(svc.installVersion('0.1.1')).rejects.toThrow(/already installed/);
    await expect(svc.installVersion('0.1.0')).rejects.toThrow(/can't be installed/);
    await expect(svc.installVersion('../../evil')).rejects.toThrow(/Unknown version/);
    expect(engine.installs).toBe(0);
  });

  it('without an installing engine it still reports new versions from GitHub', async () => {
    svc.attach({ ...engine, canInstall: false, note: 'macOS', check: engine.check.bind(engine), download: engine.download.bind(engine), install: engine.install.bind(engine) });
    const st = await svc.check(true);
    expect(st.state).toBe('available');
    expect(st.version).toBe('0.1.2');
    expect(st.canInstall).toBe(false);
    expect(engine.checks).toHaveLength(0);
    await expect(svc.download()).rejects.toThrow(/can't be installed from inside/);
  });
});
/* Made by Crumbs + 21kid */
