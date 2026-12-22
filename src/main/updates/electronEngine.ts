/**
 * The real update engine: electron-updater reading GitHub Releases.
 *
 * - Newest version: the "github" provider reads latest.yml (Windows) or
 *   latest-linux.yml (AppImage) from the newest release.
 * - A specific version (downgrade): a "generic" feed pointed at that release's
 *   download folder, with allowDowngrade on.
 * Every download is checked against the SHA-512 in that manifest before it runs.
 *
 * Installing works for the Windows setup and the Linux AppImage. macOS needs a
 * code-signed app for in-place updates, so there Underune only reports new
 * versions and links to the website.
 */
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { UPDATE_REPO } from '@shared/types';
import type { Logger } from '../core/logger';
import { plainNotes, type UpdateEngine } from './updateService';

export function createElectronEngine(log: Logger, beforeInstall: () => void): UpdateEngine {
  const appImage = process.platform === 'linux' && !!process.env.APPIMAGE;
  const canInstall = app.isPackaged && (process.platform === 'win32' || appImage);
  const note = canInstall
    ? null
    : !app.isPackaged
      ? 'This is a development build: updates are only installed by the packaged app.'
      : process.platform === 'darwin'
        ? 'On macOS, install new versions from the website (in-app installing needs a code-signed app).'
        : 'In-app updates need the AppImage version of Underune; other Linux packages update from the website.';

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = {
    info: (m: unknown) => log.debug(String(m)),
    warn: (m: unknown) => log.warn(String(m)),
    error: (m: unknown) => log.error(String(m)),
    debug: (m: unknown) => log.debug(String(m))
  };

  let progress: ((percent: number) => void) | null = null;
  autoUpdater.on('download-progress', (p) => progress?.(p.percent));

  return {
    canInstall,
    note,
    async check(target) {
      if (target) {
        autoUpdater.allowDowngrade = true;
        autoUpdater.setFeedURL({ provider: 'generic', url: `https://github.com/${UPDATE_REPO.owner}/${UPDATE_REPO.repo}/releases/download/v${target}` });
      } else {
        autoUpdater.allowDowngrade = false;
        autoUpdater.setFeedURL({ provider: 'github', owner: UPDATE_REPO.owner, repo: UPDATE_REPO.repo, releaseType: 'release' });
      }
      const r = await autoUpdater.checkForUpdates();
      if (!r || !r.isUpdateAvailable) return null;
      return { version: r.updateInfo.version, notes: plainNotes(r.updateInfo.releaseNotes) };
    },
    async download(onProgress) {
      progress = onProgress;
      try {
        await autoUpdater.downloadUpdate();
      } finally {
        progress = null;
      }
    },
    install() {
      beforeInstall();
      // Silent install (no setup pages), then start the installed version again.
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
    }
  };
}
/* Made by Crumbs + 21kid */
