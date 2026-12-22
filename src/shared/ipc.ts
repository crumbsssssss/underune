/**
 * The complete contract between the UI (renderer) and the main process.
 *
 * The renderer never touches the file system or network directly. It calls
 * `window.underune.invoke('<method>', ...args)`; the preload script forwards
 * that over one IPC channel and the main process routes it to the handler
 * registered for that method (see src/main/ipc/handlers.ts).
 *
 * Adding a feature = add a line here, implement it in main, call it from UI.
 */
import type { GameId } from './games';
import type { DeepPartial, Settings } from './settings';
import type { ErrorInfo } from './errors';
import type {
  AppInfo, AppNotification, BackupInfo, BrowseQuery, BrowseResult, CommunityFeed, CommunityStatus, CommunityUser,
  CreateInstanceInput, DownloadItem, GameState, InstallPlan, InstalledMod, InstalledModpack, Instance,
  InstanceCheckReport, LaunchRequest, LogEntry, ModCategory, ModConflict, ModHistoryEntry, ModSourceId, ModSourceInfo,
  ModUpdateInfo, ModerationItem, ModpackDetails, ModpackInstallTarget, ModpackListing, MyListing, PatchCreationResult,
  PublishModInput, PublishModpackInput, RecentLaunch, RemoteModDetails, ReportItem, RunningProcess, ScanReport,
  StorageUsage, TaskProgress, ValidationReport, Announcement, ReleaseInfo, UpdateStatus
} from './types';

export interface UnderuneApi {
  // --- application -------------------------------------------------------
  'app.getInfo': () => AppInfo;
  'app.openPath': (kind: 'data' | 'logs' | 'downloads' | 'instances' | 'backups' | 'mods') => void;
  'app.openExternal': (url: string) => void;
  'app.copyText': (text: string) => void;
  'app.getStorageUsage': () => StorageUsage;
  'app.clearCache': () => { freedBytes: number };
  'app.clearTemp': () => { freedBytes: number };
  'app.getLogs': (limit: number) => LogEntry[];
  'app.exportDiagnostics': () => { path: string } | null;
  'app.tasks': () => TaskProgress[];
  /** PNG (data: URL) of the Custom theme's logo, rendered by the UI; becomes the app icon. */
  'app.setCustomIcon': (pngDataUrl: string) => void;

  // --- app updates (GitHub Releases) --------------------------------------
  'updates.status': () => UpdateStatus;
  /** Looks for a newer version now (and downloads it when automatic updates are on). */
  'updates.check': () => UpdateStatus;
  'updates.download': () => UpdateStatus;
  /** Quits Underune, installs the downloaded version and starts it again. */
  'updates.install': () => void;
  /** Every published version, newest first. */
  'updates.releases': () => ReleaseInfo[];
  /** Downloads and installs the given (usually older) version, then restarts. Turns automatic updates off. */
  'updates.installVersion': (version: string) => UpdateStatus;

  // --- settings ----------------------------------------------------------
  'settings.get': () => Settings;
  'settings.update': (patch: DeepPartial<Settings>) => Settings;
  'settings.reset': () => Settings;
  'settings.export': () => { path: string } | null;
  'settings.import': () => Settings | null;
  'settings.chooseDirectory': (title: string) => string | null;
  'settings.chooseFile': (title: string, extensions: string[]) => string | null;

  // --- games -------------------------------------------------------------
  'games.list': () => GameState[];
  'games.rescanSteam': () => ScanReport;
  'games.lastScan': () => ScanReport | null;
  'games.verify': (gameId: GameId) => GameState;
  'games.browseForGame': (gameId: GameId) => GameState | null;
  'games.setManualPath': (gameId: GameId, path: string) => GameState;
  'games.clearManualPath': (gameId: GameId) => GameState;
  'games.openFolder': (gameId: GameId) => void;
  'games.openSteam': (gameId: GameId, kind: 'store' | 'install') => void;
  'games.setVanillaChapter': (gameId: GameId, chapter: number | null) => GameState;
  'games.chooseArtwork': (gameId: GameId) => GameState | null;
  'games.clearArtwork': (gameId: GameId) => GameState;
  'games.computeDataHash': (gameId: GameId) => string;

  // --- instances ---------------------------------------------------------
  'instances.list': () => Instance[];
  'instances.create': (input: CreateInstanceInput) => Instance;
  'instances.rename': (id: string, name: string) => Instance;
  'instances.duplicate': (id: string, name: string) => Instance;
  'instances.delete': (id: string) => void;
  'instances.setDefault': (id: string) => Instance;
  'instances.update': (id: string, patch: { selectedChapter?: number | null; saveMode?: 'isolated' | 'shared'; notes?: string }) => Instance;
  'instances.openFolder': (id: string, which: 'game' | 'saves' | 'root') => void;
  'instances.verify': (id: string) => InstanceCheckReport;
  'instances.resetToVanilla': (id: string) => Instance;

  // --- launching ---------------------------------------------------------
  'launch.start': (req: LaunchRequest) => RunningProcess;
  'launch.stop': (runId: string) => void;
  'launch.running': () => RunningProcess[];
  'launch.recent': (limit: number) => RecentLaunch[];

  // --- mod sources & browsing -------------------------------------------
  'mods.sources': () => ModSourceInfo[];
  'mods.browse': (query: BrowseQuery) => BrowseResult;
  'mods.details': (source: ModSourceId, id: string, gameId: GameId) => RemoteModDetails;
  'mods.categories': (source: ModSourceId, gameId: GameId) => ModCategory[];

  // --- mod installation --------------------------------------------------
  'mods.prepareRemote': (req: { source: ModSourceId; modId: string; fileId: string; instanceId: string; gameId: GameId }) => InstallPlan;
  'mods.prepareLocal': (req: { instanceId: string; filePath?: string }) => InstallPlan | null;
  'mods.confirmInstall': (planId: string, answers: Record<string, string>) => InstalledMod;
  'mods.discardPlan': (planId: string) => void;
  'mods.installed': (filter: { instanceId?: string; gameId?: GameId }) => InstalledMod[];
  'mods.setEnabled': (installedModId: string, enabled: boolean) => InstalledMod;
  'mods.uninstall': (installedModId: string) => void;
  'mods.reorder': (instanceId: string, orderedIds: string[]) => InstalledMod[];
  'mods.conflicts': (instanceId: string) => ModConflict[];
  'mods.checkUpdates': (instanceId?: string) => ModUpdateInfo[];
  'mods.prepareUpdate': (installedModId: string) => InstallPlan;
  'mods.reinstall': (installedModId: string) => InstalledMod;
  'mods.history': (instanceId?: string) => ModHistoryEntry[];
  'mods.openStoreFolder': (installedModId: string) => void;

  // --- modpacks ----------------------------------------------------------
  'modpacks.browse': (query: { gameId?: GameId; search?: string; sort?: string; page?: number }) => { items: ModpackListing[]; notice: string | null };
  'modpacks.details': (source: 'underune' | 'local', id: string) => ModpackDetails;
  'modpacks.install': (source: 'underune' | 'local', id: string, target: ModpackInstallTarget) => InstalledModpack;
  'modpacks.importFile': () => ModpackDetails | null;
  'modpacks.installed': () => InstalledModpack[];
  'modpacks.remove': (installedModpackId: string) => void;
  'modpacks.update': (installedModpackId: string) => InstalledModpack;
  'modpacks.exportInstance': (instanceId: string, meta: { name: string; version: string; description: string; author: string }) => { path: string } | null;

  // --- downloads ---------------------------------------------------------
  'downloads.list': () => DownloadItem[];
  'downloads.pause': (id: string) => void;
  'downloads.resume': (id: string) => void;
  'downloads.cancel': (id: string) => void;
  'downloads.retry': (id: string) => void;
  'downloads.clearHistory': () => void;
  'downloads.openFolder': (id?: string) => void;

  // --- backups -----------------------------------------------------------
  'backups.list': (instanceId: string) => BackupInfo[];
  'backups.createRestorePoint': (instanceId: string, label: string) => BackupInfo;
  'backups.restore': (backupId: string) => Instance;
  'backups.delete': (backupId: string) => void;
  'backups.restoreOriginalFiles': (instanceId: string) => Instance;

  // --- community ---------------------------------------------------------
  'community.status': () => CommunityStatus;
  'community.setServer': (url: string | null) => CommunityStatus;
  'community.register': (input: { username: string; password: string; displayName: string }) => CommunityStatus;
  'community.login': (input: { username: string; password: string }) => CommunityStatus;
  'community.logout': () => CommunityStatus;
  'community.feed': () => CommunityFeed;
  'community.creators': (query: { search?: string; sort?: 'popular' | 'new' | 'name' }) => CommunityUser[];
  'community.creator': (username: string) => { user: CommunityUser; mods: import('./types').RemoteMod[]; modpacks: ModpackListing[] };
  'community.updateProfile': (patch: { displayName?: string; bio?: string; links?: { label: string; url: string }[] }) => CommunityUser;
  'community.uploadAvatar': () => CommunityUser | null;
  'community.report': (input: { targetType: 'mod' | 'modpack' | 'creator'; targetId: string; reason: string; details: string }) => void;
  'community.moderationQueue': () => ModerationItem[];
  'community.moderate': (input: { kind: 'mod' | 'modpack'; id: string; action: 'approve' | 'reject'; reason: string }) => void;
  'community.reports': () => ReportItem[];
  'community.resolveReport': (id: string, note: string) => void;
  'community.setVerified': (username: string, verified: boolean) => void;
  'community.postAnnouncement': (input: { title: string; body: string }) => Announcement;

  // --- publishing --------------------------------------------------------
  'publish.myListings': () => MyListing[];
  'publish.chooseFile': (kind: 'mod' | 'image' | 'modpack') => string | null;
  'publish.chooseImages': () => string[];
  'publish.validateModFile': (filePath: string, gameId: GameId) => ValidationReport;
  'publish.publishMod': (input: PublishModInput) => MyListing;
  'publish.updateMod': (id: string, patch: { summary?: string; description?: string; category?: string; knownIssues?: string }) => MyListing;
  'publish.uploadModVersion': (id: string, input: { version: string; changelog: string; filePath: string; compatibleVersions: string[] }) => MyListing;
  'publish.publishModpack': (input: PublishModpackInput) => MyListing;
  'publish.withdraw': (kind: 'mod' | 'modpack', id: string) => MyListing;
  'publish.createPatch': (input: { originalPath: string; modifiedPath: string; outputPath?: string }) => PatchCreationResult | null;

  // --- notifications -----------------------------------------------------
  'notifications.list': () => AppNotification[];
  'notifications.markRead': (ids: string[] | 'all') => void;
  'notifications.clear': () => void;
}

export type ApiMethod = keyof UnderuneApi;
export type ApiArgs<M extends ApiMethod> = Parameters<UnderuneApi[M]>;
export type ApiResult<M extends ApiMethod> = ReturnType<UnderuneApi[M]>;

/** What travels back over IPC for every call. */
export type IpcEnvelope<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

/** Events pushed from main to the UI. */
export interface UnderuneEvents {
  'games.changed': GameState[];
  'instances.changed': Instance[];
  'mods.changed': { instanceId: string | null };
  'downloads.changed': DownloadItem[];
  'processes.changed': RunningProcess[];
  'notifications.added': AppNotification;
  'task.progress': TaskProgress;
  'settings.changed': Settings;
  'community.changed': CommunityStatus;
  'updates.changed': UpdateStatus;
}
export type EventName = keyof UnderuneEvents;

export const IPC_INVOKE_CHANNEL = 'underune:invoke';
export const IPC_EVENT_CHANNEL = 'underune:event';

/** The object exposed on window.underune by the preload script. */
export interface UnderuneBridge {
  invoke<M extends ApiMethod>(method: M, ...args: ApiArgs<M>): Promise<IpcEnvelope<ApiResult<M>>>;
  on<E extends EventName>(event: E, listener: (payload: UnderuneEvents[E]) => void): () => void;
  platform: string;
}
/* Made by Crumbs + 21kid */
