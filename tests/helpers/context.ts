/**
 * Builds a fully wired set of main-process services on top of a temporary
 * data folder, exactly like the real app does in src/main/services.ts, but
 * with a fake Steam environment pointing at fixture folders.
 */
import { join } from 'node:path';
import { createPaths, type AppPaths } from '../../src/main/core/paths';
import { Database } from '../../src/main/db/database';
import { EventBus } from '../../src/main/core/events';
import { silentLogger } from '../../src/main/core/logger';
import { NotificationService } from '../../src/main/core/notifications';
import { SettingsService } from '../../src/main/settings/settingsService';
import { GameService } from '../../src/main/games/gameService';
import type { SteamLocatorEnv } from '../../src/main/steam/steamLocator';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

export interface TestContext {
  paths: AppPaths;
  db: Database;
  events: EventBus;
  emitted: { event: string; payload: unknown }[];
  notifications: NotificationService;
  settings: SettingsService;
  games: GameService;
  close: () => void;
}

/**
 * A Steam locator that can only "see" the temporary test folders, so default
 * locations such as C:\Program Files (x86)\Steam on the developer's machine
 * can never leak into a test.
 */
export function fakeLocator(steamRoot: string | null, registry: Record<string, string> = {}): SteamLocatorEnv {
  const sandbox = tmpdir().toLowerCase();
  return {
    platform: 'win32',
    home: join(tmpdir(), 'no-such-home'),
    overrideRoot: steamRoot,
    regQuery: async (key, name) => registry[`${key}\\${name}`] ?? null,
    exists: (p) => p.toLowerCase().startsWith(sandbox) && existsSync(p)
  };
}

export function createContext(dataDir: string, locator: SteamLocatorEnv): TestContext {
  const paths = createPaths(join(dataDir, 'appdata'));
  const db = new Database(paths.database, silentLogger);
  const events = new EventBus();
  const emitted: TestContext['emitted'] = [];
  events.subscribe((event, payload) => emitted.push({ event, payload }));
  const notifications = new NotificationService(db, events);
  const settings = new SettingsService(db, events, silentLogger);
  const games = new GameService(db, settings, events, silentLogger, notifications, paths, locator);
  return { paths, db, events, emitted, notifications, settings, games, close: () => db.close() };
}
/* Made by Crumbs + 21kid */
