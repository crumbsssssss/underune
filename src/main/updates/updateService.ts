/**
 * App updates: Underune checks GitHub Releases for new versions, downloads
 * them in the background and installs them when it restarts. The same
 * mechanism installs an older version on request (downgrading).
 *
 * The service holds the state the UI shows; the actual download and install
 * is done by an UpdateEngine (electron-updater in the app, see
 * electronEngine.ts; a fake one in tests). Without an engine, or where the
 * engine cannot install (macOS without code signing, development builds), the
 * service still tells the user about new versions and points to the website.
 */
import { UnderuneError } from '@shared/errors';
import { DOWNLOAD_PAGE_URL, UPDATE_REPO, type ReleaseInfo, type UpdateStatus } from '@shared/types';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { NotificationService } from '../core/notifications';
import type { SettingsService } from '../settings/settingsService';
import type { HttpClient } from '../sources/http';

export interface UpdateEngine {
  /** Downloads and installs can run on this system. */
  readonly canInstall: boolean;
  /** Why they can't, for the UI (null when they can). */
  readonly note: string | null;
  /** The newest version (target null) or exactly `target`; null when there is nothing to install. */
  check(target: string | null): Promise<{ version: string; notes: string | null } | null>;
  /** Downloads the version found by the last check (checksum-verified by the engine). */
  download(onProgress: (percent: number) => void): Promise<void>;
  /** Quits the app, runs the installer and starts the new version. */
  install(): void;
}

/** The release asset that describes a version for the updater on this platform. */
export const updateManifestName = (platform: NodeJS.Platform): string =>
  platform === 'win32' ? 'latest.yml' : platform === 'darwin' ? 'latest-mac.yml' : 'latest-linux.yml';

/** Compares two "1.2.3" versions (pre-release suffixes are ignored). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/i, '').split(/[-+]/)[0].split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pa = parts(a), pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const FIRST_CHECK_DELAY_MS = 20_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Release notes from GitHub may be HTML or Markdown; the UI shows plain text. */
export function plainNotes(notes: unknown): string | null {
  const raw = Array.isArray(notes)
    ? notes.map((n) => (n && typeof n === 'object' && 'note' in n ? String((n as { note: unknown }).note ?? '') : '')).join('\n\n')
    : typeof notes === 'string' ? notes : '';
  const text = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? text.slice(0, 4000) : null;
}

interface GithubRelease {
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
  assets: { name: string }[];
}

export class UpdateService {
  private engine: UpdateEngine | null = null;
  private st: UpdateStatus;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private busy: Promise<unknown> | null = null;

  constructor(
    private readonly currentVersion: string,
    private readonly settings: SettingsService,
    private readonly http: HttpClient,
    private readonly events: EventBus,
    private readonly notifications: NotificationService,
    private readonly log: Logger,
    private readonly platform: NodeJS.Platform = process.platform
  ) {
    this.st = {
      state: 'idle', currentVersion, version: null, releaseNotes: null, percent: null, error: null, checkedAt: null,
      downgrade: false, canInstall: false, note: 'Updates are installed by the Underune setup on this system: download new versions from the website.'
    };
  }

  /** Connects the engine that downloads and installs (the main process does this at start-up). */
  attach(engine: UpdateEngine): void {
    this.engine = engine;
    this.set({ canInstall: engine.canInstall, note: engine.note });
  }

  status(): UpdateStatus {
    return { ...this.st };
  }

  /** Automatic checks: shortly after start-up, then every 6 hours, while automatic updates are on. */
  start(): void {
    this.stop();
    const tick = () => {
      if (this.settings.get().general.autoUpdate) void this.check(false).catch(() => undefined);
    };
    this.timers.push(setTimeout(tick, FIRST_CHECK_DELAY_MS));
    this.timers.push(setInterval(tick, CHECK_INTERVAL_MS));
    this.settings.onChange((next, prev) => {
      if (next.general.autoUpdate && !prev.general.autoUpdate) tick();
    });
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  /** Looks for a newer version. `manual`: the user clicked "Check for updates" (errors are shown then). */
  async check(manual = true): Promise<UpdateStatus> {
    if (this.st.state === 'downloading' || this.st.state === 'installing') return this.status();
    if (this.st.state === 'downloaded' && !this.st.downgrade) return this.status();
    return this.exclusive(async () => {
      this.set({ state: 'checking', error: null, downgrade: false, percent: null });
      try {
        let found: { version: string; notes: string | null } | null;
        if (this.engine?.canInstall) {
          found = await this.engine.check(null);
        } else {
          const newest = (await this.releases()).find((r) => r.newer);
          found = newest ? { version: newest.version, notes: newest.notes || null } : null;
        }
        const now = new Date().toISOString();
        if (!found || compareVersions(found.version, this.currentVersion) <= 0) {
          this.set({ state: 'not-available', version: null, releaseNotes: null, checkedAt: now });
          return this.status();
        }
        const isNew = this.st.version !== found.version;
        this.set({ state: 'available', version: found.version, releaseNotes: found.notes, checkedAt: now });
        this.log.info('Update available', { version: found.version });
        if (this.engine?.canInstall && this.settings.get().general.autoUpdate) {
          void this.download().catch(() => undefined);
        } else if (isNew && !manual) {
          this.notifications.add('info', `Underune ${found.version} is available`, this.engine?.canInstall
            ? 'Open Settings > Updates to download it.'
            : `Download it from ${DOWNLOAD_PAGE_URL}`);
        }
      } catch (err) {
        const message = err instanceof UnderuneError ? err.message : 'Could not check for updates.';
        this.log.warn('Update check failed', { error: String(err) });
        this.set({ state: 'error', error: `${message} Check your internet connection and try again.`, checkedAt: new Date().toISOString() });
      }
      return this.status();
    });
  }

  /** Downloads the version found by the last check. */
  async download(): Promise<UpdateStatus> {
    const engine = this.requireEngine();
    if (this.st.state !== 'available') throw new UnderuneError('INVALID_INPUT', 'There is no update to download. Check for updates first.');
    this.set({ state: 'downloading', percent: 0, error: null });
    try {
      await engine.download((percent) => this.set({ percent: Math.max(0, Math.min(100, Math.round(percent))) }));
    } catch (err) {
      this.log.warn('Update download failed', { error: String(err) });
      this.set({ state: 'error', percent: null, error: 'The download failed. Check your internet connection and try again.' });
      throw new UnderuneError('NETWORK', 'The update could not be downloaded.', { hint: 'Check your internet connection and try again.' });
    }
    this.set({ state: 'downloaded', percent: 100 });
    if (!this.st.downgrade) {
      this.notifications.add('success', `Underune ${this.st.version} is ready`, 'It installs when you restart Underune (or click "Restart and update" in Settings > Updates).');
    }
    return this.status();
  }

  /** Quits, installs the downloaded version and starts it again. */
  install(): void {
    const engine = this.requireEngine();
    if (this.st.state !== 'downloaded') throw new UnderuneError('INVALID_INPUT', 'No update has been downloaded yet.');
    this.log.info(this.st.downgrade ? 'Installing older version' : 'Installing update', { version: this.st.version });
    this.set({ state: 'installing' });
    engine.install();
  }

  /** Every published version, newest first. */
  async releases(): Promise<ReleaseInfo[]> {
    const url = `https://api.github.com/repos/${UPDATE_REPO.owner}/${UPDATE_REPO.repo}/releases?per_page=50`;
    const list = await this.http.json<GithubRelease[]>(url, {
      service: 'GitHub', cacheMs: 5 * 60 * 1000, headers: { Accept: 'application/vnd.github+json' }
    });
    const manifest = updateManifestName(this.platform);
    return (Array.isArray(list) ? list : [])
      .filter((r) => !r.draft && !r.prerelease && VERSION_RE.test(String(r.tag_name).replace(/^v/i, '')))
      .map((r): ReleaseInfo => {
        const version = r.tag_name.replace(/^v/i, '');
        return {
          version,
          name: r.name || `Underune ${version}`,
          publishedAt: r.published_at ?? '',
          notes: plainNotes(r.body) ?? '',
          current: compareVersions(version, this.currentVersion) === 0,
          newer: compareVersions(version, this.currentVersion) > 0,
          installable: !!this.engine?.canInstall && r.assets.some((a) => a.name === manifest),
          url: r.html_url
        };
      })
      .sort((a, b) => compareVersions(b.version, a.version));
  }

  /**
   * Downgrading (or installing any specific version): downloads that version
   * and restarts into it. Automatic updates are turned off first, otherwise
   * the older version would update itself straight back.
   */
  async installVersion(version: string): Promise<UpdateStatus> {
    const engine = this.requireEngine();
    const v = String(version ?? '').replace(/^v/i, '');
    if (!VERSION_RE.test(v)) throw new UnderuneError('INVALID_INPUT', 'Unknown version.');
    if (compareVersions(v, this.currentVersion) === 0) throw new UnderuneError('INVALID_INPUT', `Underune ${v} is already installed.`);
    if (this.st.state === 'downloading' || this.st.state === 'installing') throw new UnderuneError('INVALID_INPUT', 'Another update is being installed. Wait for it to finish.');
    const release = (await this.releases()).find((r) => r.version === v);
    if (!release) throw new UnderuneError('INVALID_INPUT', `Underune ${v} was not found on GitHub.`);
    if (!release.installable) {
      throw new UnderuneError('INVALID_INPUT', `Underune ${v} can't be installed from inside the app.`, { hint: `Download its setup from ${release.url} instead.` });
    }
    return this.exclusive(async () => {
      const downgrade = compareVersions(v, this.currentVersion) < 0;
      if (downgrade && this.settings.get().general.autoUpdate) this.settings.update({ general: { autoUpdate: false } });
      this.set({ state: 'checking', error: null, downgrade, version: v, releaseNotes: release.notes || null, percent: null });
      let found: { version: string; notes: string | null } | null = null;
      try {
        found = await engine.check(v);
      } catch (err) {
        this.log.warn('Version check failed', { version: v, error: String(err) });
      }
      if (!found || found.version !== v) {
        this.set({ state: 'error', downgrade: false, error: `Underune ${v} could not be prepared for installing.` });
        throw new UnderuneError('SOURCE_UNAVAILABLE', `Underune ${v} could not be prepared for installing.`, { hint: `You can download its setup from ${release.url}.` });
      }
      this.set({ state: 'available', version: v });
      await this.download();
      this.install();
      return this.status();
    });
  }

  private requireEngine(): UpdateEngine {
    if (!this.engine?.canInstall) {
      throw new UnderuneError('INVALID_INPUT', 'Updates can\'t be installed from inside Underune on this system.', { hint: `Download the setup from ${DOWNLOAD_PAGE_URL}` });
    }
    return this.engine;
  }

  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    while (this.busy) await this.busy.catch(() => undefined);
    const p = fn();
    this.busy = p;
    try {
      return await p;
    } finally {
      if (this.busy === p) this.busy = null;
    }
  }

  private set(patch: Partial<UpdateStatus>): void {
    this.st = { ...this.st, ...patch };
    this.events.emit('updates.changed', this.status());
  }
}
/* Made by Crumbs + 21kid */
