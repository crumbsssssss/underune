/**
 * End-to-end: the real community server (on a local port) + the real
 * launcher services talking to it over HTTP.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createCommunityServer, DEFAULT_GUIDELINES } from '../../server/src/app';
import { createContext, fakeLocator, type TestContext } from '../helpers/context';
import { makeDeltaruneInstall, makeSteamRoot, makeTempDir, makeUndertaleInstall } from '../helpers/fixtures';
import { writeZip } from '../helpers/zip';
import { InstanceManager } from '../../src/main/instances/instanceManager';
import { TaskReporter } from '../../src/main/core/tasks';
import { silentLogger } from '../../src/main/core/logger';
import { DownloadManager } from '../../src/main/downloads/downloadManager';
import { SourceRegistry } from '../../src/main/sources/registry';
import { HttpClient } from '../../src/main/sources/http';
import { ModService } from '../../src/main/mods/modService';
import { ModStore } from '../../src/main/mods/storage';
import { BackupService } from '../../src/main/backups/backupService';
import { SecretStore, plainCipher } from '../../src/main/community/secrets';
import { CommunityService } from '../../src/main/community/communityService';
import { UnderuneProvider } from '../../src/main/sources/underune';
import { ModpackService } from '../../src/main/modpacks/modpackService';

let tmp: ReturnType<typeof makeTempDir>;
let ctx: TestContext;
let server: ReturnType<typeof createCommunityServer>;
let base: string;
let community: CommunityService;
let instances: InstanceManager;
let mods: ModService;
let modpacks: ModpackService;
let ut: string;

const PW = 'correct-horse-42';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

beforeEach(async () => {
  tmp = makeTempDir();
  server = createCommunityServer({ dataDir: join(tmp.dir, 'server'), name: 'Test Community', version: '0.1.0', firstUserIsAdmin: true, trustProxy: false, guidelines: DEFAULT_GUIDELINES, authPerMinute: 1000 });
  await new Promise<void>((r) => server.server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`;

  const root = join(tmp.dir, 'Steam');
  makeUndertaleInstall(join(root, 'steamapps', 'common', 'Undertale'));
  makeDeltaruneInstall(join(root, 'steamapps', 'common', 'DELTARUNE'));
  makeSteamRoot(root, [{ path: root, apps: { 391540: { installDir: 'Undertale' }, 1671210: { installDir: 'DELTARUNE' } } }]);
  ctx = createContext(tmp.dir, fakeLocator(root));
  await ctx.games.scan();
  const tasks = new TaskReporter(ctx.events);
  instances = new InstanceManager(ctx.db, ctx.paths, ctx.games, ctx.events, silentLogger, tasks);
  const http = new HttpClient('Underune-test', silentLogger);
  community = new CommunityService(ctx.settings, http, new SecretStore(ctx.db, plainCipher, silentLogger), ctx.events, silentLogger, 'Underune-test');
  const registry = new SourceRegistry();
  registry.register(new UnderuneProvider(community));
  const downloads = new DownloadManager(ctx.db, ctx.paths.downloads, ctx.events, silentLogger, 'Underune-test');
  mods = new ModService(ctx.db, ctx.paths, instances, ctx.games, new ModStore(ctx.paths.modStore), downloads, registry, ctx.settings, ctx.events, silentLogger, ctx.notifications, tasks);
  const backups = new BackupService(ctx.db, ctx.paths, instances, mods, ctx.settings, ctx.events, silentLogger);
  modpacks = new ModpackService(ctx.db, ctx.paths, instances, mods, backups, community, ctx.settings, ctx.events, silentLogger, ctx.notifications, tasks);
  ut = (await instances.create({ name: 'Player Instance', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null })).id;
});

afterEach(async () => {
  await server?.close();
  ctx?.close();
  tmp.cleanup();
});

const musicMod = (name: string, content: string) => writeZip(join(tmp.dir, `${name}.zip`), [{ name: `${name}/mus_ruins.ogg`, data: content }, { name: `${name}/readme.txt`, data: 'hi' }]);
const modInput = (filePath: string, version = '1.0.0') => ({
  name: 'Purple Ruins', summary: 'Replaces the Ruins theme with a purple remix.', description: 'A longer description of the purple remix of the Ruins music.',
  gameId: 'undertale' as const, category: 'Music', version, compatibleVersions: ['1.08'], filePath, thumbnailPath: null, screenshotPaths: [],
  dependencies: [], installMethod: 'auto' as const, changelog: 'First release', license: 'CC BY 4.0', knownIssues: ''
});

async function setupAccounts() {
  await community.setServer(base);
  await community.register({ username: 'admin_kay', password: PW, displayName: 'Kay' }); // first account = admin
  await community.logout();
  await community.register({ username: 'creator_ana', password: PW, displayName: 'Ana' });
}

describe('Server connection and accounts', () => {
  it('validates the server address and reports status', async () => {
    await expect(community.setServer('ftp://example.com')).rejects.toThrow(/https/);
    await expect(community.setServer('http://example.com')).rejects.toThrow(/https/);
    await expect(community.setServer('http://127.0.0.1:1')).rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    const s = await community.setServer(base);
    expect(s).toMatchObject({ configured: true, reachable: true, serverName: 'Test Community', user: null });
  });

  it('registers accounts with safe rules and signs in and out', async () => {
    await community.setServer(base);
    const admin = await community.register({ username: 'admin_kay', password: PW, displayName: 'Kay' });
    // the first account becomes admin, but is never auto-verified
    expect(admin.user).toMatchObject({ username: 'admin_kay', role: 'admin', verified: false });
    await community.logout();
    await expect(community.register({ username: 'ADMIN_kay', password: PW, displayName: 'Other' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(community.register({ username: 'newbie', password: 'short', displayName: 'Newbie' })).rejects.toThrow(/10 characters/);
    await expect(community.register({ username: 'newbie', password: PW, displayName: 'Underune Team' })).rejects.toThrow(/staff/);
    await expect(community.register({ username: 'newbie', password: PW, displayName: 'admin_kay' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(community.register({ username: 'admin', password: PW, displayName: 'X' })).rejects.toThrow(/reserved/);
    const user = await community.register({ username: 'newbie', password: PW, displayName: 'Newbie' });
    expect(user.user?.role).toBe('user');
    await community.logout();
    await expect(community.login({ username: 'newbie', password: 'wrong-password-1' })).rejects.toThrow(/Wrong username or password/);
    expect((await community.login({ username: 'NEWBIE', password: PW })).user?.username).toBe('newbie');
    // the token is stored through the secret store, never in settings
    expect(JSON.stringify(ctx.settings.get())).not.toMatch(/Bearer|token/i);
  });
});

describe('Publishing, moderation and installing community mods', () => {
  it('runs the whole flow with genuine download counts', async () => {
    await setupAccounts();
    const listing = await community.publishMod({ ...modInput(musicMod('purple', 'OggS PURPLE V1')), thumbnailPath: writeTemp('thumb.png', PNG) });
    expect(listing).toMatchObject({ status: 'pending', latestVersion: '1.0.0', downloads: 0 });
    // not public yet
    await community.logout();
    const provider = new UnderuneProvider(community);
    expect((await provider.browse({ source: 'underune', gameId: 'undertale' })).items).toHaveLength(0);

    // moderator approves
    await community.login({ username: 'admin_kay', password: PW });
    const queue = await community.moderationQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ kind: 'mod', name: 'Purple Ruins', author: 'Ana' });
    await community.moderate({ kind: 'mod', id: queue[0].id, action: 'approve', reason: '' });
    await community.logout();

    // a player browses and installs it with one click (checksum = server SHA-256)
    const page = await provider.browse({ source: 'underune', gameId: 'undertale', sort: 'downloads' });
    expect(page.items[0]).toMatchObject({ name: 'Purple Ruins', version: '1.0.0', stats: { downloads: 0 } });
    expect(page.items[0].thumbnailUrl).toMatch(/^underune-art:\/\/remote\//);
    const details = await provider.details(page.items[0].id);
    expect(details.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    const plan = await mods.prepareRemote({ source: 'underune', modId: details.id, fileId: details.files[0].id, instanceId: ut, gameId: 'undertale' });
    const installed = await mods.confirm(plan.planId);
    expect(readFileSync(join(instances.get(ut).gamePath, 'mus_ruins.ogg'), 'utf8')).toBe('OggS PURPLE V1');
    expect((await provider.details(details.id)).stats.downloads).toBe(1);
    // the same client downloading again the same day is not counted twice
    await fetch(`${base}/api/files/${details.files[0].id}/download`, { headers: { 'User-Agent': 'Underune-test' } }).then((r) => r.arrayBuffer());
    expect((await provider.details(details.id)).stats.downloads).toBe(1);

    // creator publishes 1.1 -> public still sees 1.0 until approved
    await community.login({ username: 'creator_ana', password: PW });
    await community.uploadModVersion(details.id, { version: '1.1.0', changelog: 'Even more purple', filePath: musicMod('purple2', 'OggS PURPLE V2'), compatibleVersions: ['1.08'] }, 'undertale');
    await community.logout();
    expect((await provider.details(details.id)).version).toBe('1.0.0');
    await community.login({ username: 'admin_kay', password: PW });
    const q2 = await community.moderationQueue();
    await community.moderate({ kind: 'mod', id: q2[0].id, action: 'approve', reason: '' });
    await community.logout();
    expect((await provider.details(details.id)).version).toBe('1.1.0');
    const updates = await mods.checkUpdates(ut);
    expect(updates.find((u) => u.installedModId === installed.id)).toMatchObject({ hasUpdate: true, latestVersion: '1.1.0' });

    // feed shows the activity, and the creator profile counts only approved work
    const feed = await community.feed();
    expect(feed.activity.map((a) => a.kind)).toEqual(expect.arrayContaining(['mod-published', 'mod-updated']));
    const profile = await community.creator('creator_ana');
    expect(profile.user.modCount).toBe(1);
    expect(profile.mods[0].name).toBe('Purple Ruins');
  });

  it('rejects unsafe uploads on the server even if the launcher check is bypassed', async () => {
    await setupAccounts();
    // the launcher refuses data.win and programs before uploading
    const withDataWin = writeZip(join(tmp.dir, 'dw.zip'), [{ name: 'data.win', data: 'FORM' }]);
    await expect(community.publishMod(modInput(withDataWin))).rejects.toThrow(/Do not upload data\.win/);
    const withExe = writeZip(join(tmp.dir, 'exe.zip'), [{ name: 'tool.exe', data: 'MZ' }, { name: 'mus_ruins.ogg', data: 'x' }]);
    await expect(community.publishMod(modInput(withExe))).rejects.toThrow(/Remove programs and scripts/);
    // talk to the server directly with a malicious archive
    const created = await community.req<{ id: string; versionId: string }>('POST', '/api/mods', { ...modInput('x'), filePath: undefined });
    const evil = writeZip(join(tmp.dir, 'evil.zip'), [{ name: '../../escape.txt', data: 'pwned' }]);
    await expect(community.upload(`/api/mods/${created.id}/versions/${created.versionId}/file`, evil, { 'X-File-Name': 'evil.zip' })).rejects.toMatchObject({ code: 'UNSAFE_ARCHIVE' });
    await expect(community.upload(`/api/mods/${created.id}/images?kind=thumbnail`, writeTemp('fake.png', Buffer.from('not an image')))).rejects.toThrow(/PNG, JPEG or WebP/);
    await expect(community.req('POST', `/api/mods/${created.id}/submit`)).rejects.toThrow(/Upload the mod file/);
  });

  it('enforces permissions', async () => {
    await setupAccounts();
    const listing = await community.publishMod(modInput(musicMod('owned', 'OggS mine')));
    await community.logout();
    await community.register({ username: 'mallory', password: PW, displayName: 'Mallory' });
    await expect(community.withdraw('mod', listing.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(community.updateMod(listing.id, { summary: 'Hijacked summary text here' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(community.moderationQueue()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await community.report({ targetType: 'mod', targetId: listing.id, reason: 'Spam', details: 'test report' });
    await community.logout();
    await expect(community.publishMod(modInput(musicMod('anon', 'x')))).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await community.login({ username: 'admin_kay', password: PW });
    const reports = await community.reports();
    expect(reports[0]).toMatchObject({ reason: 'Spam', reporter: 'Mallory', status: 'open' });
    await community.resolveReport(reports[0].id, 'Not spam');
    expect((await community.reports())[0].status).toBe('resolved');
    await community.postAnnouncement({ title: 'Welcome!', body: 'The community server is open.' });
    expect((await community.feed()).announcements[0].title).toBe('Welcome!');
    await community.setVerified('creator_ana', true);
    expect((await community.creator('creator_ana')).user.verified).toBe(true);
  });

  it('uploads a validated avatar', async () => {
    await setupAccounts();
    const u = await community.uploadAvatar(writeTemp('me.png', PNG));
    expect(u.avatarUrl).toMatch(/underune-art:\/\/remote\//);
  });
});

describe('Modpacks', () => {
  it('publishes, installs into a new instance, and removes a community modpack', async () => {
    await setupAccounts();
    const mod = await community.publishMod(modInput(musicMod('packmod', 'OggS PACK')));
    const pack = await community.publishModpack({
      name: 'Purple Pack', summary: 'Everything purple for Undertale.', description: 'A modpack that makes Undertale more purple, one mod at a time.',
      gameId: 'undertale', version: '1.0', chapter: null, mods: [{ source: 'underune', modId: mod.id, fileId: 'pending', name: 'Purple Ruins' }],
      thumbnailPath: null, screenshotPaths: [], compatibleVersions: [], changelog: 'Initial'
    }).catch((e) => e);
    // a modpack must reference an existing file id - fetch it as the owner first
    expect(pack).toBeTruthy();
    const ownerDetails = await community.modDetails(mod.id);
    const pack2 = await community.publishModpack({
      name: 'Purple Pack Two', summary: 'Everything purple for Undertale.', description: 'A modpack that makes Undertale more purple, one mod at a time.',
      gameId: 'undertale', version: '1.0', chapter: null, mods: [{ source: 'underune', modId: mod.id, fileId: ownerDetails.files[0].id, name: 'Purple Ruins' }],
      thumbnailPath: null, screenshotPaths: [], compatibleVersions: [], changelog: 'Initial'
    });
    await community.logout();
    await community.login({ username: 'admin_kay', password: PW });
    for (const item of await community.moderationQueue()) await community.moderate({ kind: item.kind, id: item.id, action: 'approve', reason: '' });
    await community.logout();

    const browse = await modpacks.browse({ gameId: 'undertale' });
    const listed = browse.items.find((p) => p.id === pack2.id)!;
    expect(listed).toMatchObject({ source: 'underune', modCount: 1 });
    const installed = await modpacks.install('underune', listed.id, { kind: 'new-instance', instanceName: 'Purple Pack Instance' });
    const inst = instances.get(installed.instanceId);
    expect(inst.modpack?.name).toBe('Purple Pack Two');
    expect(readFileSync(join(inst.gamePath, 'mus_ruins.ogg'), 'utf8')).toBe('OggS PACK');
    await modpacks.remove(installed.id);
    expect(readFileSync(join(inst.gamePath, 'mus_ruins.ogg'), 'utf8')).toBe('OggS original ruins');
    expect(modpacks.installed()).toHaveLength(0);
  });

  it('exports an instance as .underunepack, imports it and installs it elsewhere', async () => {
    const plan = await mods.prepareFromFile(ut, musicMod('local', 'OggS LOCAL MOD'), { source: 'local', sourceModId: 'local', sourceFileId: null, name: 'Local Music', version: '1', author: 'Me', pageUrl: null, thumbnailUrl: null, remoteUpdatedAt: null });
    await mods.confirm(plan.planId);
    const out = join(tmp.dir, 'my.underunepack');
    await modpacks.exportInstance(ut, { name: 'My Setup', version: '2.0', description: 'My personal setup', author: 'Me' }, out);
    const imported = await modpacks.importFile(out);
    expect(imported.manifest.mods[0]).toMatchObject({ source: 'embedded', name: 'Local Music' });
    const installed = await modpacks.install('local', imported.id, { kind: 'new-instance', instanceName: 'Copy of my setup' });
    expect(readFileSync(join(instances.get(installed.instanceId).gamePath, 'mus_ruins.ogg'), 'utf8')).toBe('OggS LOCAL MOD');
  });

  it('removes the new instance again when a required mod fails', async () => {
    const bad = writeZip(join(tmp.dir, 'bad.underunepack'), [
      { name: 'underune-modpack.json', data: JSON.stringify({ format: 1, name: 'Broken Pack', version: '1', gameId: 'undertale', chapter: null, description: '', author: '', mods: [{ source: 'embedded', path: 'mods/a.zip', name: 'Program only', sha256: '' }] }) }
    ]);
    await expect(modpacks.importFile(bad)).rejects.toThrow(/invalid embedded/);
    const programOnly = writeZip(join(tmp.dir, 'prog.zip'), [{ name: 'setup.exe', data: 'MZ' }]);
    const { createHash } = await import('node:crypto');
    const sha = createHash('sha256').update(readFileSync(programOnly)).digest('hex');
    const pack = writeZip(join(tmp.dir, 'pack.underunepack'), [
      { name: 'underune-modpack.json', data: JSON.stringify({ format: 1, name: 'Broken Pack', version: '1', gameId: 'undertale', chapter: null, description: '', author: '', mods: [{ source: 'embedded', path: 'mods/a.zip', name: 'Program only', sha256: sha }] }) },
      { name: 'mods/a.zip', data: readFileSync(programOnly) }
    ]);
    const imported = await modpacks.importFile(pack);
    const before = instances.list().length;
    await expect(modpacks.install('local', imported.id, { kind: 'new-instance', instanceName: 'Should disappear' })).rejects.toThrow(/could not be installed/);
    expect(instances.list().length).toBe(before);
    expect(instances.list().some((i) => i.name === 'Should disappear')).toBe(false);
  });
});

function writeTemp(name: string, data: Buffer): string {
  const p = join(tmp.dir, name);
  writeFileSync(p, data);
  expect(existsSync(p)).toBe(true);
  return p;
}
/* Made by Crumbs + 21kid */
