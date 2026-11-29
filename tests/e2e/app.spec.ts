/**
 * End-to-end: drives the real Underune app like a user would.
 * Uses a fake Steam library in a temporary folder (see helpers.ts); nothing
 * here starts a game, opens Steam or touches real files.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Instance } from '@shared/types';
import { write7z, writeZip } from '../helpers/zip';
import { invoke, launchApp, makeSandbox, nav, PACKAGED_EXE, type Running, type Sandbox } from './helpers';

test.describe.configure({ mode: 'serial' });

let sb: Sandbox;
let run: Running;

test.beforeAll(async () => {
  sb = makeSandbox();
  run = await launchApp(sb);
});

test.afterAll(async () => {
  await run?.app.close().catch(() => undefined);
  sb?.cleanup();
});

test('detects both games from the Steam library with their real versions', async () => {
  const { win } = run;
  const undertale = win.locator('[data-testid="game-card-undertale"]');
  const deltarune = win.locator('[data-testid="game-card-deltarune"]');
  await expect(undertale).toContainText('v1.08');
  await expect(undertale).toContainText('Build 4279148');
  await expect(deltarune).toContainText('v1.52');
  await expect(win.locator('[data-testid="credit-footer"]')).toHaveText(/Made By Crumbs And 21kid/);
});

test('every page in the sidebar opens without errors', async () => {
  const { win } = run;
  const pages: [string, string][] = [
    ['home', 'Home'], ['games', 'Games'], ['mods', 'Mods'], ['modpacks', 'Modpacks'], ['my-mods', 'My Mods'],
    ['instances', 'Instances'], ['downloads', 'Downloads'], ['community', 'Community'], ['publish', 'Publish'],
    ['creators', 'Creator Profiles'], ['settings', 'Settings'], ['about', 'About Underune']
  ];
  for (const [id, title] of pages) {
    await nav(win, id);
    await expect(win.locator('.page-heading h1')).toHaveText(title);
    await expect(win.locator(`[data-nav="${id}"]`)).toHaveClass(/active/);
    await expect(win.locator('.content')).not.toBeEmpty();
  }
  expect(run.errors).toEqual([]);
});

test('creates, renames, duplicates and deletes an instance through the UI', async () => {
  const { win } = run;
  await nav(win, 'instances');
  await win.click('[data-testid="create-instance"]');
  await win.selectOption('[data-testid="instance-game"]', 'undertale');
  await win.fill('[data-testid="instance-name"]', 'E2E Run');
  await win.click('[data-testid="confirm-create-instance"]');
  const card = win.locator('[data-testid="instance-E2E Run"]');
  await expect(card).toBeVisible({ timeout: 60_000 });

  await card.locator('[aria-label="Instance actions"]').click();
  await win.click('.menu button:has-text("Rename")');
  await win.fill('.modal input', 'E2E Main');
  await win.click('.modal-foot button:has-text("Save")');
  await expect(win.locator('[data-testid="instance-E2E Main"]')).toBeVisible();

  await win.locator('[data-testid="instance-E2E Main"] [aria-label="Instance actions"]').click();
  await win.click('.menu button:has-text("Duplicate")');
  await win.fill('.modal input', 'E2E Copy');
  await win.click('.modal-foot button:has-text("Duplicate")');
  const copy = win.locator('[data-testid="instance-E2E Copy"]');
  await expect(copy).toBeVisible({ timeout: 60_000 });

  await copy.locator('[aria-label="Instance actions"]').click();
  await win.click('.menu button:has-text("Delete instance")');
  await win.click('.modal-foot button:has-text("Delete instance")');
  await expect(copy).toHaveCount(0);
  await expect(win.locator('[data-testid="instance-E2E Main"]')).toBeVisible();
});

test('the chapter selector shows exactly the chapters of the installed game', async () => {
  const { win } = run;
  await nav(win, 'home');
  await win.click('[data-testid="select-chapter-deltarune"]');
  const grid = win.locator('[data-testid="chapter-grid"]');
  await expect(grid).toBeVisible();
  for (const n of [1, 2, 3, 4]) await expect(grid.locator(`[data-testid="chapter-${n}"]`)).toBeVisible();
  await expect(grid.locator('[data-testid="chapter-5"]')).toHaveCount(0);
  await expect(grid).toContainText("A Cyber's World");
  await grid.locator('[data-testid="chapter-2"]').click();
  await win.click('[data-testid="save-chapter"]');
  await expect(win.locator('[data-testid="game-card-deltarune"]')).toContainText("Chapter 2 · A Cyber's World");
});

test('installs zip and 7z mods into an instance, and the UI toggle really restores the original file', async () => {
  const { win } = run;
  const instances = await invoke<Instance[]>(win, 'instances.list');
  const inst = instances.find((i) => i.name === 'E2E Main')!;
  const menuFile = join(inst.gamePath, 'mus_menu0.ogg');
  const original = readFileSync(menuFile, 'utf8');

  const zip = writeZip(join(sb.dir, 'pink-menu.zip'), [{ name: 'Pink Menu/mus_menu0.ogg', data: 'OggS pink menu music', deflate: true }]);
  const plan = await invoke<{ planId: string }>(win, 'mods.prepareLocal', { instanceId: inst.id, filePath: zip });
  await invoke(win, 'mods.confirmInstall', plan.planId, {});
  expect(readFileSync(menuFile, 'utf8')).toBe('OggS pink menu music');

  // a 7z archive goes through the bundled WebAssembly 7-Zip (inside app.asar when packaged)
  const sevenZip = await write7z(join(sb.dir, 'ruins-extra.7z'), { 'Extra/mus_ruins.ogg': 'OggS blossom ruins' });
  const plan7z = await invoke<{ planId: string }>(win, 'mods.prepareLocal', { instanceId: inst.id, filePath: sevenZip });
  await invoke(win, 'mods.confirmInstall', plan7z.planId, {});
  expect(readFileSync(join(inst.gamePath, 'mus_ruins.ogg'), 'utf8')).toBe('OggS blossom ruins');

  await nav(win, 'my-mods');
  const row = win.locator('[data-testid="installed-pink-menu"]');
  await expect(row).toBeVisible();
  await expect(win.locator('[data-testid="installed-ruins-extra"]')).toBeVisible();
  await row.locator('button.toggle').click();
  await expect.poll(() => readFileSync(menuFile, 'utf8')).toBe(original);
  await row.locator('button.toggle').click();
  await expect.poll(() => readFileSync(menuFile, 'utf8')).toBe('OggS pink menu music');
});

test('the Deltarune Demo is shown as not installed, with the official way to get it', async () => {
  const { win } = run;
  await nav(win, 'games');
  await win.click('.segmented button:has-text("Demo")');
  await expect(win.locator('[data-testid="game-detail-deltarune-demo"]')).toContainText('Not installed');
  await expect(win.locator('button:has-text("Install free demo via Steam")').first()).toBeVisible();
});

test('a rescan finds the library again', async () => {
  const { win } = run;
  await nav(win, 'games');
  await win.click('[data-testid="rescan-steam"]');
  await expect(win.locator('.toast', { hasText: 'Steam scan finished' })).toBeVisible();
});

test('all five themes apply, and Purple is the default', async () => {
  const { win } = run;
  const bodyBg = () => win.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const launchBg = async () => {
    await nav(win, 'home');
    return win.locator('[data-testid="launch-undertale"]').evaluate((el) => getComputedStyle(el).backgroundImage);
  };
  await expect.poll(bodyBg).toBe('rgb(16, 13, 25)');
  expect(await launchBg()).toContain('rgb(139, 92, 246)');
  const themes: [string, string, string][] = [
    ['blossom', 'rgb(255, 246, 249)', 'rgb(236, 72, 153)'],
    ['dark', 'rgb(19, 13, 17)', 'rgb(236, 72, 153)'],
    ['white', 'rgb(251, 250, 251)', 'rgb(236, 72, 153)'],
    ['crimson', 'rgb(10, 10, 10)', 'rgb(220, 38, 38)'],
    ['purple', 'rgb(16, 13, 25)', 'rgb(139, 92, 246)']
  ];
  for (const [theme, bg, buttonColor] of themes) {
    await nav(win, 'settings');
    await win.click('[data-settings="appearance"]');
    await win.click(`[data-theme-option="${theme}"]`);
    await expect.poll(bodyBg).toBe(bg);
    expect(await launchBg()).toContain(buttonColor);
  }
});

test('the packaged app loads its own fonts', async () => {
  test.skip(!PACKAGED_EXE, 'Only meaningful for the packaged app (the dev build lives in a very deep scratch folder).');
  const { win } = run;
  const statuses = await win.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => /Outfit|Inter/.test(f.family)).map((f) => f.status);
  });
  expect(statuses).toContain('loaded');
  expect(statuses).not.toContain('error');
  expect(run.failedRequests.filter((r) => r.startsWith('file:'))).toEqual([]);
});

test('settings and instances survive a restart', async () => {
  let { win } = run;
  await nav(win, 'settings');
  await win.click('[data-settings="general"]');
  await win.fill('.setting-row input.input >> nth=0', 'Sakura');
  await win.locator('.setting-row input.input >> nth=0').blur();
  await win.click('[data-settings="appearance"]');
  await win.click('[data-theme-option="dark"]');
  await expect.poll(() => win.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

  await run.app.close();
  run = await launchApp(sb);
  win = run.win;
  await expect.poll(() => win.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await expect(win.locator('.profile-name')).toHaveText('Sakura');
  await nav(win, 'instances');
  await expect(win.locator('[data-testid="instance-E2E Main"]')).toBeVisible();
  expect(run.errors).toEqual([]);
});
/* Made by Crumbs + 21kid */
