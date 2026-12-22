/**
 * Data types shared by the main process, the preload bridge and the UI.
 * Everything here must be plain, structured-cloneable data (no classes,
 * functions or Dates) because it travels over Electron IPC.
 * Timestamps are ISO-8601 strings.
 */
import type { GameDefinition, GameId } from './games';

// ---------------------------------------------------------------------------
// Games & installations
// ---------------------------------------------------------------------------

export type InstallStatus =
  | 'installed'
  | 'not-installed'
  | 'scanning'
  | 'needs-verification'
  | 'invalid-path'
  | 'files-missing';

export type InstallSource = 'steam' | 'manual';

export interface GameVersionInfo {
  /** Version text found in the game's own data (e.g. "1.08", "1.52"). */
  displayVersion: string | null;
  /** Steam build id from the appmanifest (only for Steam installs). */
  steamBuildId: string | null;
  /** Build timestamp stored in data.win (GEN8 chunk). */
  dataBuiltAt: string | null;
  /** GameMaker bytecode version of data.win. */
  bytecodeVersion: number | null;
  /** SHA-256 of the main data.win, computed on demand. */
  dataSha256: string | null;
}

export interface ChapterInfo {
  number: number;
  /** Title from the installed game's chapter-select data, if present. */
  title: string | null;
  folder: string;
  available: boolean;
  /** Why the chapter cannot be launched (only when available === false). */
  reason: string | null;
  /** Window title the chapter's data declares, e.g. "DELTARUNE Chapter 2". */
  displayName: string | null;
  dataBuiltAt: string | null;
}

export interface GameInstallation {
  gameId: GameId;
  status: InstallStatus;
  path: string | null;
  source: InstallSource | null;
  steamLibrary: string | null;
  executable: string | null;
  version: GameVersionInfo;
  chapters: ChapterInfo[];
  /** Human readable problems found during verification. */
  problems: string[];
  detectedAt: string | null;
  verifiedAt: string | null;
}

export interface GameArtwork {
  /** underune-art:// URLs (or null when nothing is available). */
  hero: string | null;
  logo: string | null;
  portrait: string | null;
  /** Where the artwork came from, shown in the UI for transparency. */
  origin: 'steam-cache' | 'custom' | 'none';
}

export interface GameState {
  definition: GameDefinition;
  installation: GameInstallation;
  artwork: GameArtwork;
  instanceCount: number;
  installedModCount: number;
  defaultInstanceId: string | null;
  /** Chapter remembered for the "Vanilla" launch (null = chapter select). */
  vanillaChapter: number | null;
  locked: boolean;
}

export interface SteamLibraryInfo {
  path: string;
  label: string;
  appIds: number[];
  exists: boolean;
}

export interface ScanReport {
  steamRoot: string | null;
  steamRootSource: string | null;
  libraries: SteamLibraryInfo[];
  found: { gameId: GameId; status: InstallStatus; path: string | null; message: string }[];
  warnings: string[];
  durationMs: number;
  scannedAt: string;
}

// ---------------------------------------------------------------------------
// Instances
// ---------------------------------------------------------------------------

export type SaveMode = 'isolated' | 'shared';
export type InstanceStatus = 'creating' | 'ready' | 'broken' | 'busy';

export interface Instance {
  id: string;
  name: string;
  gameId: GameId;
  createdAt: string;
  updatedAt: string;
  lastPlayedAt: string | null;
  isDefault: boolean;
  /** null = open Deltarune's own chapter select. */
  selectedChapter: number | null;
  saveMode: SaveMode;
  status: InstanceStatus;
  /** Folder that contains the instance's private copy of the game. */
  gamePath: string;
  savesPath: string;
  sourcePath: string;
  sourceBuildId: string | null;
  sizeBytes: number;
  notes: string;
  modCount: number;
  enabledModCount: number;
  modpack: { id: string; name: string; version: string; source: string } | null;
}

export interface CreateInstanceInput {
  name: string;
  gameId: GameId;
  saveMode: SaveMode;
  selectedChapter: number | null;
  makeDefault?: boolean;
}

export interface InstanceCheckReport {
  instanceId: string;
  ok: boolean;
  checkedFiles: number;
  problems: string[];
}

// ---------------------------------------------------------------------------
// Launching & processes
// ---------------------------------------------------------------------------

export interface LaunchRequest {
  gameId: GameId;
  /** Instance id, or "vanilla" for the untouched Steam installation. */
  instanceId: string;
  /** Deltarune chapter; null/undefined opens the game's chapter select. */
  chapter?: number | null;
  /** Vanilla only: start through the Steam client (steam://rungameid). */
  viaSteam?: boolean;
}

export interface RunningProcess {
  runId: string;
  pid: number | null;
  gameId: GameId;
  instanceId: string;
  instanceName: string;
  chapter: number | null;
  startedAt: string;
  viaSteam: boolean;
  saveMode: SaveMode;
  state: 'running' | 'exited';
  exitCode: number | null;
}

export interface RecentLaunch {
  id: number;
  gameId: GameId;
  instanceId: string;
  instanceName: string;
  chapter: number | null;
  launchedAt: string;
  exitedAt: string | null;
  exitCode: number | null;
}

// ---------------------------------------------------------------------------
// Mod sources & remote listings
// ---------------------------------------------------------------------------

export type ModSourceId = 'gamebanana' | 'gamejolt' | 'underune' | 'local';

export interface ModSourceInfo {
  id: ModSourceId;
  name: string;
  description: string;
  available: boolean;
  /** Why it is unavailable (e.g. community server not configured). */
  unavailableReason: string | null;
  sorts: SortOption[];
  supportsCategories: boolean;
  supportsSearch: boolean;
  homepage: string | null;
}

export interface SortOption {
  id: string;
  label: string;
  /** "server" = the source sorts; "client" = Underune sorts the loaded page. */
  mode: 'server' | 'client';
}

export interface ModCategory {
  id: string;
  name: string;
  itemCount: number | null;
}

export interface BrowseQuery {
  source: ModSourceId;
  gameId: GameId;
  search?: string;
  categoryId?: string | null;
  sort?: string;
  page?: number;
  perPage?: number;
}

export interface RemoteAuthor {
  id: string | null;
  name: string;
  url: string | null;
  avatarUrl: string | null;
}

export interface RemoteMod {
  source: ModSourceId;
  id: string;
  name: string;
  summary: string;
  author: RemoteAuthor;
  gameId: GameId;
  category: string | null;
  version: string | null;
  thumbnailUrl: string | null;
  pageUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Only filled when the source reports real numbers. */
  stats: { downloads: number | null; likes: number | null; views: number | null };
  tags: string[];
  /** Source-specific notes, e.g. "Standalone fan game". */
  kind: 'mod' | 'fangame' | 'unknown';
  hasContentWarning: boolean;
  isObsolete: boolean;
}

export interface RemoteModFile {
  id: string;
  fileName: string;
  sizeBytes: number | null;
  description: string;
  addedAt: string | null;
  downloads: number | null;
  /** Checksums published by the source; used to verify downloads. */
  md5: string | null;
  sha256: string | null;
  /** Result of the source's own malware analysis, if published. */
  sourceScan: string | null;
  containsExecutable: boolean | null;
  /** Game Jolt build information (package/release). */
  label: string | null;
}

export interface RemoteModDetails extends RemoteMod {
  /** Plain text: HTML from third-party sites is converted to text, never rendered. */
  description: string;
  images: string[];
  files: RemoteModFile[];
  license: string | null;
  credits: { group: string; names: string[] }[];
  changelog: { version: string; date: string | null; text: string }[];
  requirements: string[];
  knownIssues: string[];
  compatibleVersions: string[];
}

export interface BrowseResult {
  items: RemoteMod[];
  page: number;
  perPage: number;
  total: number | null;
  hasMore: boolean;
  notice: string | null;
}

// ---------------------------------------------------------------------------
// Mod installation
// ---------------------------------------------------------------------------

export type PlanOperationKind = 'overlay' | 'patch';

export interface PlanOperation {
  kind: PlanOperationKind;
  /** Path inside the mod archive (or the patch file). */
  sourceEntry: string;
  /** Destination relative to the game folder, "/" separated. */
  targetPath: string;
  /** True when the destination already exists in the game folder. */
  replacesExisting: boolean;
  sizeBytes: number;
  note: string | null;
}

export interface PlanSkippedEntry {
  entry: string;
  reason: string;
  severity: 'info' | 'warning' | 'blocked';
}

export interface PlanChoice {
  id: string;
  question: string;
  options: { id: string; label: string }[];
  defaultOptionId: string;
}

export interface InstallPlan {
  planId: string;
  instanceId: string;
  gameId: GameId;
  modName: string;
  source: ModSourceId;
  operations: PlanOperation[];
  skipped: PlanSkippedEntry[];
  choices: PlanChoice[];
  warnings: string[];
  errors: string[];
  conflicts: { modId: string; modName: string; paths: string[] }[];
  canInstall: boolean;
  needsUserInput: boolean;
  archive: { fileName: string; sizeBytes: number; sha256: string; format: string };
  detectedFormat: string;
}

export interface ModFileRecord {
  targetPath: string;
  kind: PlanOperationKind;
  /** Hash of the stored payload (overlay file or patch). */
  payloadSha256: string;
  /** Hash the target had when the mod was applied (patch source check). */
  expectedInputSha256: string | null;
  /** Hash of the result after applying this mod. */
  outputSha256: string | null;
}

export interface InstalledMod {
  id: string;
  instanceId: string;
  gameId: GameId;
  source: ModSourceId;
  sourceModId: string;
  sourceFileId: string | null;
  name: string;
  version: string | null;
  author: string | null;
  enabled: boolean;
  loadOrder: number;
  installedAt: string;
  updatedAt: string;
  pageUrl: string | null;
  thumbnailUrl: string | null;
  archiveName: string;
  archiveSha256: string;
  remoteUpdatedAt: string | null;
  files: ModFileRecord[];
  warnings: string[];
  modpackInstallId: string | null;
}

export interface ModUpdateInfo {
  installedModId: string;
  name: string;
  currentVersion: string | null;
  latestVersion: string | null;
  latestUpdatedAt: string | null;
  hasUpdate: boolean;
  reason: string;
}

export interface ModHistoryEntry {
  id: number;
  instanceId: string;
  instanceName: string;
  modName: string;
  action: 'install' | 'uninstall' | 'enable' | 'disable' | 'update' | 'reinstall' | 'reorder' | 'restore' | 'rollback';
  at: string;
  details: string;
}

export interface ModConflict {
  instanceId: string;
  path: string;
  mods: { id: string; name: string; kind: PlanOperationKind }[];
  severity: 'warning' | 'error';
  message: string;
}

// ---------------------------------------------------------------------------
// Modpacks
// ---------------------------------------------------------------------------

export type ModpackModRef =
  | { source: 'gamebanana'; modId: string; fileId: string; name: string; md5?: string | null; optional?: boolean }
  | { source: 'gamejolt'; modId: string; fileId: string; name: string; optional?: boolean }
  | { source: 'underune'; modId: string; fileId: string; name: string; sha256?: string | null; optional?: boolean }
  | { source: 'embedded'; path: string; name: string; sha256: string; optional?: boolean };

export interface ModpackManifest {
  format: 1;
  name: string;
  version: string;
  gameId: GameId;
  chapter: number | null;
  description: string;
  author: string;
  mods: ModpackModRef[];
  /** Answers for install-plan questions, keyed by mod index then choice id. */
  choices?: Record<string, Record<string, string>>;
  changelog?: string;
}

export interface ModpackListing {
  source: 'underune' | 'local';
  id: string;
  name: string;
  summary: string;
  author: RemoteAuthor;
  gameId: GameId;
  version: string;
  modCount: number;
  thumbnailUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  downloads: number | null;
  category: string | null;
}

export interface ModpackDetails extends ModpackListing {
  description: string;
  manifest: ModpackManifest;
  images: string[];
  changelog: { version: string; date: string | null; text: string }[];
}

export interface InstalledModpack {
  id: string;
  instanceId: string;
  instanceName: string;
  source: 'underune' | 'local';
  sourceId: string;
  name: string;
  version: string;
  installedAt: string;
  modIds: string[];
  manifest: ModpackManifest;
}

export interface ModpackInstallTarget {
  kind: 'new-instance' | 'existing-instance';
  instanceName?: string;
  instanceId?: string;
}

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

export type DownloadState = 'queued' | 'downloading' | 'paused' | 'verifying' | 'completed' | 'failed' | 'cancelled';

export interface DownloadItem {
  id: string;
  url: string;
  label: string;
  fileName: string;
  destPath: string;
  state: DownloadState;
  totalBytes: number | null;
  receivedBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  checksum: { algorithm: 'md5' | 'sha256'; value: string } | null;
  verified: boolean;
  error: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  source: ModSourceId | 'other';
}

// ---------------------------------------------------------------------------
// Backups
// ---------------------------------------------------------------------------

export interface BackupInfo {
  id: string;
  instanceId: string;
  kind: 'restore-point' | 'originals';
  label: string;
  createdAt: string;
  sizeBytes: number;
  fileCount: number;
  modCount: number;
}

// ---------------------------------------------------------------------------
// Community
// ---------------------------------------------------------------------------

export type CommunityRole = 'user' | 'moderator' | 'admin';

export interface CommunityUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  links: { label: string; url: string }[];
  role: CommunityRole;
  verified: boolean;
  createdAt: string;
  modCount: number;
  modpackCount: number;
}

export interface CommunityStatus {
  configured: boolean;
  serverUrl: string | null;
  reachable: boolean;
  serverName: string | null;
  serverVersion: string | null;
  user: CommunityUser | null;
  error: string | null;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  author: string;
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  kind: 'mod-published' | 'mod-updated' | 'modpack-published' | 'creator-joined';
  title: string;
  subtitle: string;
  at: string;
  targetType: 'mod' | 'modpack' | 'creator';
  targetId: string;
}

export interface CommunityFeed {
  announcements: Announcement[];
  activity: ActivityItem[];
  featuredCreators: CommunityUser[];
  popularCreators: CommunityUser[];
  newCreators: CommunityUser[];
  guidelines: string;
}

export type ListingStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'withdrawn';

export interface MyListing {
  id: string;
  kind: 'mod' | 'modpack';
  name: string;
  gameId: GameId;
  status: ListingStatus;
  statusReason: string | null;
  latestVersion: string | null;
  downloads: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublishModInput {
  name: string;
  summary: string;
  description: string;
  gameId: GameId;
  category: string;
  version: string;
  compatibleVersions: string[];
  filePath: string;
  thumbnailPath: string | null;
  screenshotPaths: string[];
  dependencies: string[];
  installMethod: 'auto' | 'manifest';
  changelog: string;
  license: string;
  knownIssues: string;
}

export interface PublishModpackInput {
  name: string;
  summary: string;
  description: string;
  gameId: GameId;
  version: string;
  chapter: number | null;
  mods: ModpackModRef[];
  thumbnailPath: string | null;
  screenshotPaths: string[];
  compatibleVersions: string[];
  changelog: string;
}

export interface ModerationItem {
  id: string;
  kind: 'mod' | 'modpack';
  name: string;
  author: string;
  gameId: GameId;
  version: string | null;
  submittedAt: string;
  validation: string[];
}

export interface ReportItem {
  id: string;
  targetType: 'mod' | 'modpack' | 'creator';
  targetId: string;
  targetName: string;
  reason: string;
  details: string;
  reporter: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface ValidationReport {
  ok: boolean;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  format: string;
  entries: number;
  errors: string[];
  warnings: string[];
  installableFiles: string[];
}

// ---------------------------------------------------------------------------
// App, notifications, logs, storage
// ---------------------------------------------------------------------------

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  dataDir: string;
  logsDir: string;
  isPackaged: boolean;
}

export interface AppNotification {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface LogEntry {
  at: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  scope: string;
  message: string;
}

export interface StorageUsage {
  totalBytes: number;
  instancesBytes: number;
  modStoreBytes: number;
  downloadsBytes: number;
  backupsBytes: number;
  cacheBytes: number;
  logsBytes: number;
  databaseBytes: number;
  freeBytes: number | null;
}

export interface TaskProgress {
  taskId: string;
  label: string;
  /** 0..1, or null for indeterminate. */
  progress: number | null;
  detail: string;
  done: boolean;
  error: string | null;
}

export interface PatchCreationResult {
  outputPath: string;
  patchSizeBytes: number;
  sourceSha256: string;
  targetSha256: string;
  copiedBytes: number;
  addedBytes: number;
}

// --- app updates ------------------------------------------------------------

/** Where Underune's releases are published (GitHub Releases). */
export const UPDATE_REPO = { owner: 'crumbsssssss', repo: 'underune' } as const;
export const DOWNLOAD_PAGE_URL = 'https://underune.pages.dev/download/';

export type UpdateState =
  | 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'installing' | 'error';

export interface UpdateStatus {
  state: UpdateState;
  currentVersion: string;
  /** The version found: a newer one, or the older one chosen for a downgrade. */
  version: string | null;
  /** Plain-text release notes of `version`. */
  releaseNotes: string | null;
  /** Download progress, 0-100 (state "downloading"). */
  percent: number | null;
  error: string | null;
  /** ISO time of the last finished check. */
  checkedAt: string | null;
  /** True while `version` is an older version being installed on request. */
  downgrade: boolean;
  /** Updates can be downloaded and installed from inside the app (the Windows installer and the Linux AppImage). */
  canInstall: boolean;
  /** Why in-app installing is unavailable here (shown in Settings), or null. */
  note: string | null;
}

/** One published Underune version, for the version list in Settings. */
export interface ReleaseInfo {
  version: string;
  name: string;
  publishedAt: string;
  notes: string;
  current: boolean;
  newer: boolean;
  /** This release can be installed from inside the app on this system. */
  installable: boolean;
  url: string;
}
/* Made by Crumbs + 21kid */
