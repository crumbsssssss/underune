// Captures screenshots of the real, running Underune app (built with
// `npm run build`). Uses a throw-away data folder so it never touches the
// user's real Underune data. Steam detection is real but read-only.
//
//   node scripts/screenshots.mjs <dataDir> <outDir> [scenario]
import { _electron as electron } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dataDir = resolve(process.argv[2] ?? 'tmp-screenshot-data');
const outDir = resolve(process.argv[3] ?? 'Documentation/Obsidian/Assets/screenshots');
const scenario = process.argv[4] ?? 'preview';
mkdirSync(outDir, { recursive: true });
if (existsSync(dataDir) && readdirSync(dataDir).length > 0) {
  console.log(`The data folder ${dataDir} is not empty. Use a new or empty folder; it is deleted afterwards.`);
  process.exit(1);
}

const app = await electron.launch({
  args: ['.'],
  env: { ...process.env, UNDERUNE_DATA_DIR: dataDir, ELECTRON_ENABLE_LOGGING: '0' }
});
const win = await app.firstWindow();
win.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(`[renderer ${m.type()}]`, m.text()));
win.on('pageerror', (e) => console.log('[renderer exception]', e.message));
win.on('requestfailed', (r) => console.log('[request failed]', r.url().slice(-140), r.failure()?.errorText));
app.process().stdout?.on('data', (d) => process.env.SHOW_MAIN_LOG === '1' && process.stdout.write(`[main] ${d}`));
app.process().stderr?.on('data', (d) => console.log(`[main err] ${String(d).trim()}`));
await app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0];
  w.setSize(1480, 920);
  w.center();
  // The test window opens on the real desktop: let real mouse clicks pass
  // through it so they cannot change pages mid-capture. Playwright's own
  // (CDP) input still reaches the page.
  w.setIgnoreMouseEvents(true);
});
const shot = async (name) => {
  await win.waitForTimeout(700);
  await win.screenshot({ path: join(outDir, `${name}.png`) });
  console.log('saved', name);
};
const nav = async (id) => {
  await win.click(`[data-nav="${id}"]`);
  await win.waitForTimeout(400);
};

try {
  await win.waitForSelector('.game-card', { timeout: 30000 });
} catch (err) {
  await win.screenshot({ path: join(outDir, 'debug-startup.png') });
  console.log('Start-up did not finish; debug screenshot saved. Body text:', (await win.innerText('body')).slice(0, 500));
  await app.close();
  process.exit(1);
}
// wait until the start-up Steam scan has finished (a scan report exists and nothing is scanning)
for (let i = 0; i < 120; i++) {
  const done = await win.evaluate(async () => {
    const scan = await window.underune.invoke('games.lastScan');
    const games = await window.underune.invoke('games.list');
    return scan.ok && scan.value !== null && games.ok && games.value.every((g) => g.installation.status !== 'scanning');
  });
  if (done) break;
  await win.waitForTimeout(500);
}

try {
if (scenario === 'preview') {
  // Create two instances through the real UI.
  const createInstance = async (game, name, chapter) => {
    await nav('instances');
    await win.click('[data-testid="create-instance"]');
    await win.selectOption('[data-testid="instance-game"]', game);
    await win.fill('[data-testid="instance-name"]', name);
    if (chapter) await win.selectOption('.modal select >> nth=1', String(chapter));
    await win.click('[data-testid="confirm-create-instance"]');
    await win.waitForSelector(`[data-testid="instance-${name}"]`, { timeout: 180000 });
  };
  await createInstance('undertale', 'Modded Run', null);
  await createInstance('deltarune', 'Chapter 2 Speedrun', 2);
  await shot('03-instances');

  await nav('home');
  await shot('01-home');
  await win.click('[data-testid="select-chapter-deltarune"]');
  await win.waitForSelector('[data-testid="chapter-grid"]');
  await shot('04-chapter-selector');
  await win.keyboard.press('Escape');

  await nav('games');
  await shot('02-games-undertale');
  await win.click('.segmented button:has-text("DELTARUNE"):not(:has-text("Demo"))');
  await win.waitForTimeout(300);
  await shot('05-games-deltarune');
  await win.click('.segmented button:has-text("Demo")');
  await shot('06-games-demo-locked');
}

if (scenario === 'mods') {
  const invoke = (method, ...args) => win.evaluate(([m, a]) => window.underune.invoke(m, ...a), [method, args]);
  const create = async (gameId, name) => {
    const r = await invoke('instances.create', { name, gameId, saveMode: 'isolated', selectedChapter: null, makeDefault: true });
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  };
  const ut = await create('undertale', 'Modded Run');
  await create('deltarune', 'Deltarune Mods');
  await win.waitForTimeout(500);

  // Home with the new logo
  await nav('home');
  await shot('00-home-new-logo');

  // GameBanana browser (real data), Deltarune, default sort "Most downloaded"
  await nav('mods');
  await win.click('[data-testid="mods-game-deltarune"]');
  await win.waitForSelector('[data-testid="mod-card"]', { timeout: 60000 });
  await win.waitForTimeout(2500); // thumbnails through the cached image proxy
  await shot('07-mods-gamebanana');

  await win.click('[data-testid="mod-card"] >> nth=0');
  await win.waitForSelector('[data-testid="mod-details"]', { timeout: 60000 });
  await win.waitForTimeout(2000);
  await shot('08-mod-details');
  await win.keyboard.press('Escape');

  await win.selectOption('[data-testid="mods-sort"]', 'Generic_LatestUpdated');
  await win.waitForTimeout(3000);
  await shot('09-mods-sorted-recent');

  await win.click('.segmented button:has-text("Game Jolt")');
  await win.waitForSelector('[data-testid="mod-card"]', { timeout: 60000 });
  await win.waitForTimeout(2500);
  await shot('10-mods-gamejolt');

  // Install a small test mod built locally from the user's own game files.
  const zipPath = join(dataDir, 'ruins-menu-theme.zip');
  const { default: yazl } = await import('yazl');
  const { readFileSync, createWriteStream } = await import('node:fs');
  const ruins = readFileSync(join(ut.gamePath, 'mus_ruins.ogg'));
  await new Promise((resolveZip) => {
    const z = new yazl.ZipFile();
    z.addBuffer(ruins, 'Ruins Menu Theme/mus_menu0.ogg');
    z.addBuffer(Buffer.from('Plays the Ruins music on the title menu. Test mod made by Underune.'), 'Ruins Menu Theme/readme.txt');
    z.end();
    z.outputStream.pipe(createWriteStream(zipPath)).on('close', resolveZip);
  });
  const plan = await invoke('mods.prepareLocal', { instanceId: ut.id, filePath: zipPath });
  if (!plan.ok) throw new Error(plan.error.message);
  const done = await invoke('mods.confirmInstall', plan.value.planId, {});
  if (!done.ok) throw new Error(done.error.message);
  await nav('my-mods');
  await win.waitForSelector('[data-testid^="installed-"]', { timeout: 30000 });
  await shot('11-my-mods');
  await nav('downloads');
  await shot('12-downloads');
}

if (scenario === 'full') {
  const { spawn } = await import('node:child_process');
  const { default: yazl } = await import('yazl');
  const { readFileSync, createWriteStream } = await import('node:fs');
  const invoke = async (method, ...args) => {
    const r = await win.evaluate(([m, a]) => window.underune.invoke(m, ...a), [method, args]);
    if (!r.ok) throw new Error(`${method}: ${r.error.message}`);
    return r.value;
  };
  // 1. a real community server on this PC (local test server)
  const serverData = join(dataDir, 'community-server');
  const server = spawn(process.execPath, ['server/dist/underune-server.mjs'], {
    env: { ...process.env, UNDERUNE_PORT: '48722', UNDERUNE_DATA_DIR: serverData, UNDERUNE_SERVER_NAME: 'Local test server' },
    stdio: 'ignore'
  });
  await new Promise((r) => setTimeout(r, 1500));
  try {
    const ut = await invoke('instances.create', { name: 'Modded Run', gameId: 'undertale', saveMode: 'isolated', selectedChapter: null, makeDefault: true });
    await invoke('instances.create', { name: 'Chapter 2 Speedrun', gameId: 'deltarune', saveMode: 'isolated', selectedChapter: 2, makeDefault: true });
    // test mod made from the user's own files
    const zipPath = join(dataDir, 'ruins-menu-theme.zip');
    await new Promise((resolveZip) => {
      const z = new yazl.ZipFile();
      z.addBuffer(readFileSync(join(ut.gamePath, 'mus_ruins.ogg')), 'Ruins Menu Theme/mus_menu0.ogg');
      z.addBuffer(Buffer.from('Plays the Ruins music on the title menu.'), 'Ruins Menu Theme/readme.txt');
      z.end();
      z.outputStream.pipe(createWriteStream(zipPath)).on('close', resolveZip);
    });
    const plan = await invoke('mods.prepareLocal', { instanceId: ut.id, filePath: zipPath });
    await invoke('mods.confirmInstall', plan.planId, {});

    await invoke('community.setServer', 'http://127.0.0.1:48722');
    await invoke('community.register', { username: 'kay', password: 'purple-ruins-2026', displayName: 'Kay' });
    await invoke('community.postAnnouncement', { title: 'Welcome to the local test server', body: 'This server runs on this PC to demonstrate publishing and moderation.' });
    await invoke('community.logout');
    await invoke('community.register', { username: 'ana_mods', password: 'purple-ruins-2026', displayName: 'Ana' });
    await invoke('community.updateProfile', { bio: 'I make small music mods for Undertale.' });
    const mod = await invoke('publish.publishMod', {
      name: 'Ruins Menu Theme', summary: 'Plays the Ruins music on the Undertale title menu.', description: 'A tiny test mod built from your own game files: the title menu plays the Ruins theme.',
      gameId: 'undertale', category: 'Music', version: '1.0.0', compatibleVersions: ['1.08'], filePath: zipPath, thumbnailPath: null, screenshotPaths: [],
      dependencies: [], installMethod: 'auto', changelog: 'First release', license: 'CC BY 4.0', knownIssues: ''
    });
    await invoke('community.logout');
    await invoke('community.login', { username: 'kay', password: 'purple-ruins-2026' });
    const queue = await invoke('community.moderationQueue');
    await invoke('community.moderate', { kind: 'mod', id: queue[0].id, action: 'approve', reason: '' });
    void mod;
    // second submission stays pending so the moderation queue has something to show
    await invoke('community.logout');
    await invoke('community.login', { username: 'ana_mods', password: 'purple-ruins-2026' });
    await invoke('publish.publishMod', {
      name: 'Ruins Menu Theme (Night)', summary: 'A second test submission waiting for review.', description: 'Used to show the moderation queue in the screenshots of Underune.',
      gameId: 'undertale', category: 'Music', version: '0.9.0', compatibleVersions: ['1.08'], filePath: zipPath, thumbnailPath: null, screenshotPaths: [],
      dependencies: [], installMethod: 'auto', changelog: 'Beta', license: 'CC BY 4.0', knownIssues: ''
    });

    await nav('home');
    await win.waitForTimeout(2500);
    await shot('20-home-panels');
    await win.evaluate(() => document.querySelector('.content').scrollTo(0, 99999));
    await shot('21-home-panels-bottom');

    await nav('publish');
    await win.click('text=My listings');
    await shot('22-publish-my-listings');
    await win.click('text=Publish a mod');
    await win.fill('input[placeholder="e.g. Sakura Ruins Remix"]', 'Sakura Ruins Remix');
    await win.fill('.card input >> nth=2', 'A gentle cherry-blossom remix of the Ruins theme for Undertale.');
    await win.click('button:has-text("Next")');
    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, zipPath);
    await win.click('button:has-text("Choose file")');
    await win.waitForSelector('text=Ready to publish', { timeout: 30000 });
    await shot('23-publish-wizard-validation');
    await nav('publish');
    await win.click('text=Create patch');
    await shot('24-create-patch');

    await nav('community');
    await win.waitForTimeout(1200);
    await shot('25-community-hub');
    await nav('creators');
    await win.waitForTimeout(1000);
    await shot('26-creators');
    await win.click('.instance-grid .card >> nth=0');
    await win.waitForTimeout(1200);
    await shot('27-creator-profile');

    await invoke('community.logout');
    await invoke('community.login', { username: 'kay', password: 'purple-ruins-2026' });
    await nav('community');
    await win.click('.segmented button:has-text("Moderation")');
    await win.waitForTimeout(1200);
    await shot('28-moderation');

    await nav('mods');
    await win.click('.segmented button:has-text("Underune Community")');
    await win.click('[data-testid="mods-game-undertale"]');
    await win.waitForSelector('[data-testid="mod-card"]', { timeout: 30000 });
    await shot('29-mods-community-source');

    const packPath = join(dataDir, 'my-setup.underunepack');
    await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, packPath);
    await invoke('modpacks.exportInstance', ut.id, { name: 'Ruins Lover Pack', version: '1.0', description: 'My Undertale setup with the Ruins menu theme.', author: 'Kay' });
    await invoke('modpacks.importFile');
    await nav('modpacks');
    await win.waitForTimeout(1200);
    await shot('30-modpacks');

    await nav('settings');
    await shot('31-settings-general');
    for (const [section, name] of [['games', '32-settings-games'], ['storage', '33-settings-storage'], ['appearance', '34-settings-appearance'], ['advanced', '35-settings-advanced']]) {
      await win.click(`[data-settings="${section}"]`);
      await win.waitForTimeout(800);
      await shot(name);
    }
    await win.click('[data-settings="appearance"]');
    await win.click('[data-theme-option="white"]');
    await win.waitForTimeout(600);
    await nav('home');
    await shot('36-white-theme');
    for (const [theme, name] of [['dark', '38-night-blossom-theme'], ['blossom', '39-cherry-blossom-theme'], ['crimson', '40-crimson-theme']]) {
      await invoke('settings.update', { appearance: { theme } });
      await nav('home');
      await shot(name);
    }
    await invoke('settings.update', { appearance: { theme: 'purple' } });
    await nav('about');
    await shot('37-about');
  } finally {
    server.kill();
  }
}

} finally {
  // Always close the app and remove the throw-away data, even after a failure.
  await app.close().catch(() => undefined);
  if (process.env.KEEP_DATA !== '1') rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
/* Made by Crumbs + 21kid */
