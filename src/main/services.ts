/**
 * Composition root: creates every main-process service once and wires them
 * together. Tests build the same graph with fake Steam/process helpers
 * (see tests/helpers/context.ts).
 */
import { join } from 'node:path';
import type { AppPaths } from './core/paths';
import { createPaths } from './core/paths';
import { Database } from './db/database';
import { EventBus } from './core/events';
import { createLogger, LogSink, type Logger } from './core/logger';
import { NotificationService } from './core/notifications';
import { TaskReporter } from './core/tasks';
import { SettingsService } from './settings/settingsService';
import { GameService } from './games/gameService';
import { InstanceManager } from './instances/instanceManager';
import { Launcher } from './launch/launcher';
import { SaveSwap } from './launch/saveSwap';
import { systemProcessProbe } from './launch/processes';
import { defaultLocatorEnv } from './steam/steamLocator';
import { DownloadManager } from './downloads/downloadManager';
import { HttpClient } from './sources/http';
import { SourceRegistry } from './sources/registry';
import { GameBananaProvider } from './sources/gamebanana';
import { GameJoltProvider } from './sources/gamejolt';
import { ModStore } from './mods/storage';
import { ModService } from './mods/modService';
import { BackupService } from './backups/backupService';
import { ImageProxy } from './system/imageProxy';
import { SecretStore, plainCipher, type Cipher } from './community/secrets';
import { CommunityService } from './community/communityService';
import { UnderuneProvider } from './sources/underune';
import { ModpackService } from './modpacks/modpackService';
import { UpdateService } from './updates/updateService';

export interface ServicesOptions {
  dataDir: string;
  appVersion: string;
  openExternal: (url: string) => Promise<void>;
  echoLogs?: boolean;
  /** OS-backed encryption for the community token (Electron safeStorage). */
  cipher?: Cipher;
}

export interface Services {
  paths: AppPaths;
  logSink: LogSink;
  log: Logger;
  db: Database;
  events: EventBus;
  notifications: NotificationService;
  tasks: TaskReporter;
  settings: SettingsService;
  games: GameService;
  instances: InstanceManager;
  launcher: Launcher;
  saveSwap: SaveSwap;
  http: HttpClient;
  downloads: DownloadManager;
  sources: SourceRegistry;
  mods: ModService;
  backups: BackupService;
  images: ImageProxy;
  secrets: SecretStore;
  community: CommunityService;
  modpacks: ModpackService;
  updates: UpdateService;
  appVersion: string;
  userAgent: string;
}

export function createServices(opts: ServicesOptions): Services {
  const paths = createPaths(opts.dataDir);
  const logSink = new LogSink(paths.logs, opts.echoLogs ?? false);
  const log = createLogger(logSink, 'main');
  const db = new Database(paths.database, log.child('db'));
  const events = new EventBus();
  const notifications = new NotificationService(db, events);
  const tasks = new TaskReporter(events);
  const settings = new SettingsService(db, events, log.child('settings'));
  logSink.setLevel(settings.get().advanced.logLevel);
  if (settings.get().downloads.directory) paths.downloads = settings.get().downloads.directory!;
  const userAgent = `Underune/${opts.appVersion} (Undertale & Deltarune launcher)`;

  const games = new GameService(db, settings, events, log.child('games'), notifications, paths, defaultLocatorEnv());
  const instances = new InstanceManager(db, paths, games, events, log.child('instances'), tasks);
  games.statsProvider = (gameId) => instances.stats(gameId);

  const localAppData = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? paths.root, 'AppData', 'Local');
  const saveSwap = new SaveSwap(join(paths.saveVault, 'swap.json'), localAppData, log.child('saves'));
  const launcher = new Launcher(db, games, instances, settings, events, log.child('launch'), notifications, saveSwap, systemProcessProbe, opts.openExternal);

  const http = new HttpClient(userAgent, log.child('http'));
  const downloads = new DownloadManager(db, paths.downloads, events, log.child('downloads'), userAgent);
  const applyDownloadSettings = () => {
    const s = settings.get().downloads;
    downloads.maxConcurrent = s.maxConcurrent;
    downloads.retryAttempts = s.retryAttempts;
  };
  applyDownloadSettings();

  const secrets = new SecretStore(db, opts.cipher ?? plainCipher, log.child('secrets'));
  const community = new CommunityService(settings, http, secrets, events, log.child('community'), userAgent);

  const sources = new SourceRegistry();
  sources.register(new GameBananaProvider(http));
  sources.register(new GameJoltProvider(http));
  sources.register(new UnderuneProvider(community));

  const mods = new ModService(db, paths, instances, games, new ModStore(paths.modStore), downloads, sources, settings, events, log.child('mods'), notifications, tasks);
  const backups = new BackupService(db, paths, instances, mods, settings, events, log.child('backups'));
  const images = new ImageProxy(paths.cache, userAgent, log.child('images'));
  images.extraHosts = () => {
    const h = community.host();
    return h ? [h] : [];
  };
  const modpacks = new ModpackService(db, paths, instances, mods, backups, community, settings, events, log.child('modpacks'), notifications, tasks);
  const updates = new UpdateService(opts.appVersion, settings, http, events, notifications, log.child('updates'));

  if (db.recoveredFromCorruption) {
    notifications.add('warning', 'Database repaired', `Underune's database was damaged and has been recreated. The damaged copy was kept at ${db.recoveredFromCorruption}.`);
  }
  settings.onChange((next, prev) => {
    logSink.setLevel(next.advanced.logLevel);
    applyDownloadSettings();
    if (next.downloads.directory !== prev.downloads.directory) {
      paths.downloads = next.downloads.directory ?? join(paths.root, 'downloads');
      downloads.setDirectory(paths.downloads);
    }
  });
  log.info('Services started', { dataDir: paths.root, version: opts.appVersion });

  return {
    paths, logSink, log, db, events, notifications, tasks, settings, games, instances, launcher, saveSwap, http, downloads, sources, mods, backups, images,
    secrets, community, modpacks, updates, appVersion: opts.appVersion, userAgent
  };
}
/* Made by Crumbs + 21kid */
