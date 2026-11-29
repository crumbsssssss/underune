/**
 * Helpers for the end-to-end tests: a sandbox with a fake Steam client and
 * a launcher for the real app pointed at it.
 */
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { resolve, join } from 'node:path';
import { makeDeltaruneInstall, makeSteamRoot, makeTempDir, makeUndertaleInstall } from '../helpers/fixtures';

export const PROJECT_ROOT = resolve(__dirname, '..', '..');
/** Set to the packaged Underune.exe to test the installed build instead of out/. */
export const PACKAGED_EXE = process.env.UNDERUNE_E2E_EXE ? resolve(PROJECT_ROOT, process.env.UNDERUNE_E2E_EXE) : null;

export interface Sandbox {
  dir: string;
  steamRoot: string;
  dataDir: string;
  cleanup: () => void;
}

/** A fake Steam client with Undertale 1.08 and Deltarune 1.52 (chapters 1-4); no demo. */
export function makeSandbox(): Sandbox {
  const t = makeTempDir('underune-e2e-');
  const steamRoot = join(t.dir, 'Steam');
  makeSteamRoot(steamRoot, [{ path: steamRoot, apps: { 391540: { installDir: 'Undertale', buildId: '4279148' }, 1671210: { installDir: 'DELTARUNE', buildId: '24484059' } } }]);
  makeUndertaleInstall(join(steamRoot, 'steamapps', 'common', 'Undertale'));
  makeDeltaruneInstall(join(steamRoot, 'steamapps', 'common', 'DELTARUNE'), { chapters: [1, 2, 3, 4] });
  return { dir: t.dir, steamRoot, dataDir: join(t.dir, 'data'), cleanup: t.cleanup };
}

export interface Running {
  app: ElectronApplication;
  win: Page;
  /** Uncaught exceptions in the UI. */
  errors: string[];
  /** Requests that failed (URL + reason). */
  failedRequests: string[];
}

export async function launchApp(sb: Sandbox): Promise<Running> {
  const env = { ...process.env, UNDERUNE_DATA_DIR: sb.dataDir, UNDERUNE_STEAM_ROOT: sb.steamRoot, UNDERUNE_DISABLE_REGISTRY: '1' };
  const app = PACKAGED_EXE
    ? await electron.launch({ executablePath: PACKAGED_EXE, args: [], env })
    : await electron.launch({ args: [PROJECT_ROOT], cwd: PROJECT_ROOT, env });
  const win = await app.firstWindow();
  const errors: string[] = [];
  const failedRequests: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('requestfailed', (r) => failedRequests.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  // The test window opens on the real desktop: real mouse clicks pass through
  // it, so they cannot interfere. Playwright's own input still reaches the page.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setIgnoreMouseEvents(true));
  await win.waitForSelector('.game-card', { timeout: 60_000 });
  // wait for the start-up Steam scan to finish
  await win.waitForFunction(async () => {
    const scan = await window.underune.invoke('games.lastScan');
    const games = await window.underune.invoke('games.list');
    return scan.ok && scan.value !== null && games.ok && games.value.every((g: { installation: { status: string } }) => g.installation.status !== 'scanning');
  }, undefined, { timeout: 60_000, polling: 250 });
  return { app, win, errors, failedRequests };
}

/** Calls the app's API from the page, like the UI does. Throws the app's error message on failure. */
export async function invoke<T = unknown>(win: Page, method: string, ...args: unknown[]): Promise<T> {
  const r = await win.evaluate(
    ([m, a]) => (window.underune.invoke as unknown as (name: string, ...rest: unknown[]) => Promise<unknown>)(m, ...a),
    [method, args] as const
  );
  const res = r as { ok: boolean; value?: T; error?: { message: string } };
  if (!res.ok) throw new Error(`${method}: ${res.error?.message}`);
  return res.value as T;
}

export async function nav(win: Page, page: string): Promise<void> {
  await win.click(`[data-nav="${page}"]`);
}
/* Made by Crumbs + 21kid */
