/**
 * Underune - Electron main process entry point.
 *
 * Responsibilities: single-instance lock, window creation (secure defaults),
 * the underune-art:// image protocol, IPC routing, tray, OS notifications
 * and start-up tasks (save-swap recovery, Steam scan).
 */
import { app, BrowserWindow, ipcMain, Menu, nativeImage, net, Notification, protocol, safeStorage, shell, Tray } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { toErrorInfo } from '@shared/errors';
import { IPC_EVENT_CHANNEL, IPC_INVOKE_CHANNEL } from '@shared/ipc';
import type { ThemeId } from '@shared/settings';
import { createServices, type Services } from './services';
import { createHandlers, isSafeExternalUrl, type Handlers } from './ipc/handlers';

protocol.registerSchemesAsPrivileged([
  { scheme: 'underune-art', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

if (process.env.UNDERUNE_DATA_DIR) app.setPath('userData', process.env.UNDERUNE_DATA_DIR);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let services: Services | null = null;
let quitting = false;

const iconPath = (): string => join(app.isPackaged ? process.resourcesPath : join(__dirname, '../../build'), 'icon.png');

/** Window colours for a theme: the background shown before the UI paints, and the caption-button symbols. */
function windowColors(theme: ThemeId): { background: string; symbols: string } {
  switch (theme) {
    case 'blossom': return { background: '#FFF6F9', symbols: '#9D174D' };
    case 'white': return { background: '#FBFAFB', symbols: '#9D174D' };
    case 'dark': return { background: '#130D11', symbols: '#F9A8D4' };
    case 'crimson': return { background: '#0A0A0A', symbols: '#FCA5A5' };
    default: return { background: '#100D19', symbols: '#C4B5FD' };
  }
}

function createWindow(): void {
  const s = services!;
  const colors = windowColors(s.settings.get().appearance.theme);
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    title: 'Underune',
    backgroundColor: colors.background,
    icon: iconPath(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: colors.symbols, height: 40 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      webviewTag: false
    }
  });

  // Never open new windows or navigate away from the app UI.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url !== mainWindow?.webContents.getURL()) e.preventDefault();
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('close', (e) => {
    const behavior = s.settings.get().general.closeBehavior;
    if (!quitting && behavior === 'minimize-to-tray') {
      e.preventDefault();
      mainWindow?.hide();
      ensureTray();
    }
  });
  mainWindow.on('minimize', () => {
    if (s.settings.get().general.minimizeToTray) {
      mainWindow?.hide();
      ensureTray();
    }
  });
  mainWindow.on('closed', () => (mainWindow = null));

  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
}

function ensureTray(): void {
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }));
  tray.setToolTip('Underune');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Underune', click: () => showWindow() },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } }
    ])
  );
  tray.on('click', () => showWindow());
}

function showWindow(): void {
  if (!mainWindow) createWindow();
  mainWindow?.show();
  if (mainWindow?.isMinimized()) mainWindow.restore();
  mainWindow?.focus();
}

function registerIpc(handlers: Handlers): void {
  ipcMain.handle(IPC_INVOKE_CHANNEL, async (event, method: string, args: unknown) => {
    // Only our own window may call into the main process.
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      return { ok: false, error: { code: 'FORBIDDEN', message: 'Request rejected.' } };
    }
    const handler = (handlers as Record<string, ((...a: unknown[]) => unknown) | undefined>)[method];
    if (typeof handler !== 'function') {
      return { ok: false, error: { code: 'NOT_FOUND', message: `Unknown action "${method}".` } };
    }
    try {
      const value = await handler(...(Array.isArray(args) ? args : []));
      return { ok: true, value: value === undefined ? null : value };
    } catch (err) {
      const info = toErrorInfo(err);
      services?.log.child('ipc').warn(`${method} failed`, { code: info.code, message: info.message });
      if (info.code === 'INTERNAL') services?.log.child('ipc').error('Unexpected error', { method, error: err instanceof Error ? err.stack : String(err) });
      return { ok: false, error: info };
    }
  });
}

/**
 * underune-art:// serves images to the UI:
 *   steam/<appid>/<kind>  - artwork from the user's local Steam cache
 *   custom/<gameId>       - artwork the user picked
 *   remote/<url>          - allow-listed remote images through the disk cache
 * Nothing else on disk can be reached through this protocol.
 */
function registerArtworkProtocol(): void {
  protocol.handle('underune-art', async (request) => {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    let file: string | null = null;
    if (url.hostname === 'remote') file = parts[0] ? await services!.images.resolve(parts.join('/')) : null;
    else file = services?.games.resolveArtworkFile(url.hostname, parts) ?? null;
    if (!file) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.underune.launcher');
    services = createServices({
      dataDir: app.getPath('userData'),
      appVersion: app.getVersion(),
      openExternal: (url) => shell.openExternal(url),
      echoLogs: !app.isPackaged,
      cipher: {
        available: () => safeStorage.isAsyncEncryptionAvailable(),
        encrypt: (plain) => safeStorage.encryptStringAsync(plain),
        decrypt: async (data) => {
          const r = await safeStorage.decryptStringAsync(data);
          return { value: r.result, reEncrypt: r.shouldReEncrypt };
        }
      }
    });
    const s = services;
    registerArtworkProtocol();
    registerIpc(createHandlers(s, () => mainWindow));

    // Forward service events to the UI.
    s.events.subscribe((event, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_EVENT_CHANNEL, event, payload);
    });
    // Desktop notifications when the window is in the background.
    s.notifications.onAdded = (n) => {
      if (!s.settings.get().general.notifications || mainWindow?.isFocused() || !Notification.isSupported()) return;
      new Notification({ title: n.title, body: n.message, icon: iconPath() }).show();
    };
    const applyStartup = () => {
      if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.settings.get().general.launchAtStartup });
    };
    applyStartup();
    s.settings.onChange(applyStartup);
    // Keep the window background and caption buttons in step with the theme.
    s.settings.onChange((next, prev) => {
      if (next.appearance.theme === prev.appearance.theme || !mainWindow || mainWindow.isDestroyed()) return;
      const c = windowColors(next.appearance.theme);
      mainWindow.setBackgroundColor(c.background);
      mainWindow.setTitleBarOverlay({ color: '#00000000', symbolColor: c.symbols, height: 40 });
    });

    createWindow();

    await s.launcher.recoverSaveSwap().catch((err) => s.log.error('Save swap recovery failed', { error: String(err) }));
    await s.mods.cleanupTemp().catch(() => undefined);
    await s.mods.recoverInterrupted().catch((err) => s.log.error('Mod recovery failed', { error: String(err) }));
    if (s.settings.get().games.autoScanOnStartup || !s.games.lastScan()) {
      s.games.scan().catch((err) => s.log.error('Start-up scan failed', { error: String(err) }));
    }
  });

  app.on('before-quit', () => {
    quitting = true;
    const warning = services?.launcher.shutdownWarning();
    if (warning) services?.log.warn(warning);
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('will-quit', () => services?.db.close());
}
/* Made by Crumbs + 21kid */
